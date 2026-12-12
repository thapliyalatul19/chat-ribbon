// Feature 3 (pure part): which Claude Code chats on this machine are waiting on you?
// A chat is waiting when its last turn ended in a question to you (a menu question, or a final line of the reply that ends in
// a question mark) and no user turn follows. A chat that is running and stopped on a tool call with no result for 15 s or more
// is listed too, as a possible permission prompt (the file cannot tell it from a long tool run). With a permission-wait folder set,
// such a chat is listed only when a live wait file says so (docs/permission-wait-folder.md). Source: Claude Code's own transcript
// files under the projects folder, and the wait files when that folder is set, nothing else.
// Cost is bounded: only the tail of a file is read (it grows only if the tail holds no reply), a file that did not change
// (size + mtime) is not read again, and a scan repeats at most every minIntervalMs. No network, no vscode.
'use strict';
const fs = require('fs');
const path = require('path');
const safefs = require('./safefs');

const TAIL = 256 * 1024, TAIL_MAX = 4 * 1024 * 1024;
const SCAN_BYTES_MAX = 96 * 1024 * 1024;   // all reads of one scan together (tails and heads); checked BEFORE every read, so it is a hard limit
const SCAN_FILES_MAX = 400;                // chats looked at in one scan, newest first; the rest are reported as not checked

// The line as an add-on phrase is matched against it: emphasis and code marks, double quotes and quote marks around words
// removed (an apostrophe inside a word stays: don't), a leading ">" removed, runs of white space made one space.
function plainForPhrase(line) {
  return String(line || '')
    .replace(/^\s*>+/, '')
    .replace(/[*_`"“”„]/g, '')
    .replace(/(?<![\p{L}\p{N}])['‘’]|['‘’](?![\p{L}\p{N}])/gu, '')
    .replace(/\s+/g, ' ').trim();
}

// The reply's final line that ends in "?", ignoring code fences and quotes. null when the reply does not end on a question.
// phrases (optional) = { test(line) }: add-on phrases that also mark the last line as a possible question.
function lastQuestionLine(text, phrases) {
  const lines = String(text || '').split(/\r?\n/);
  let fence = false, last = null;
  for (const ln of lines) {
    const s = ln.trim();
    if (s.startsWith('```')) { fence = !fence; continue; }
    if (!s || fence) continue;
    last = s.startsWith('>') ? null : s;     // a quoted line is not the reply's own last line
  }
  if (!last) return null;
  const plain = last.replace(/[*_`\s]+$/, '');
  const clean = last.replace(/^[-*\d.)\s]+/, '').replace(/\*\*/g, '');
  if (/\?$/.test(plain) && plain.length >= 3) return clean;
  return phrases && (phrases.test(clean) || phrases.test(plainForPhrase(clean))) ? clean : null;
}

const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '');
const NOT_TYPED = [/^<task-notification>/, /^<local-command-(caveat|stdout|stderr)>/, /^Stop hook feedback:/, /^Base directory for this skill:/, /^<system-reminder>/, /^Caveat: /];

const PERMISSION_WAIT_MS = 15000;   // an unanswered tool call younger than this is just a tool starting up

// One line of what a tool call wants to run: Bash command, Edit/Write file path, else the first string field. At most 80 characters, one line.
function toolArgument(name, input) {
  const inp = input && typeof input === 'object' ? input : {};
  let v = typeof inp.command === 'string' ? inp.command : typeof inp.file_path === 'string' ? inp.file_path : null;
  if (v === null) for (const k of Object.keys(inp)) if (typeof inp[k] === 'string' && inp[k].trim()) { v = inp[k]; break; }
  const line = String(v || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || '';
  return line.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 80);
}

const WAIT_FILE_MAX = 64 * 1024;

// The wait file of one session: <folder>/<session id>.json, written by a Claude Code hook. Returns { at, message } when it says
// a permission prompt appeared at or after the transcript's last write (a later write means it was answered), else null.
// Missing, too large, unreadable or not JSON = no file.
function permissionWait(folder, id, transcriptMtimeMs) {
  if (!SESSION_ID.test(id)) return null;
  try {
    const j = JSON.parse(safefs.readHead(path.join(folder, id + '.json'), { root: folder, maxBytes: WAIT_FILE_MAX }).text.replace(/^\uFEFF/, ''));
    if (!j || j.state !== 'awaiting-permission' || typeof j.at !== 'string') return null;
    const at = Date.parse(j.at);
    if (!(at >= Math.floor(transcriptMtimeMs))) return null;       // "at" has whole milliseconds, a file time can have a fraction
    const message = typeof j.message === 'string' ? j.message.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 500) : '';
    return { at, message };
  } catch { return null; }
}

// Walk the records of a transcript (or its tail) in order and say where the chat stands.
// Returns { waiting, kind: 'ask'|'prose'|null, question, ts, cwd, sawReply, pending }.
// pending = { tool, arg, ts } when the end of the chat is a tool call (not a menu question) with no result yet. Whether that is a
// permission prompt cannot be told from the file (a long tool run looks the same), so the scanner decides by age.
function analyze(records, phrases) {
  let kind = null, text = null, ts = null, cwd = null, sawReply = false, ask = null, lastTools = null, toolTs = null;
  const resolved = new Set();
  for (const rec of records) {
    if (!rec || typeof rec !== 'object' || rec.isSidechain) continue;
    if (typeof rec.cwd === 'string' && rec.cwd) cwd = rec.cwd;
    const content = rec.message && rec.message.content;
    if (rec.type === 'user') {
      if (rec.isMeta) continue;
      if (Array.isArray(content) && content.some(b => b && b.type === 'tool_result')) {
        for (const b of content) if (b && b.type === 'tool_result') resolved.add(b.tool_use_id);
        kind = 'tool_result'; continue;
      }
      const t = textOf(content).trim();
      if (!t || NOT_TYPED.some(re => re.test(t))) continue;
      kind = 'user'; continue;                                   // a typed prompt (a command or an interrupt note counts too)
    }
    if (rec.type === 'attachment' && rec.attachment && rec.attachment.type === 'queued_command') {
      const a = rec.attachment, p = textOf(a.prompt).trim();
      if (p && (a.origin ? a.origin.kind === 'human' : !/^<task-notification>/.test(p))) kind = 'user';
      continue;
    }
    if (rec.type === 'assistant') {
      sawReply = true;
      if (rec.isApiErrorMessage) { kind = 'error'; continue; }
      const blocks = Array.isArray(content) ? content : [];
      const tools = blocks.filter(b => b && b.type === 'tool_use');
      ts = rec.timestamp || ts;
      if (tools.length) {
        const a = tools.find(b => b.name === 'AskUserQuestion');
        if (a) { ask = { id: a.id, q: (((a.input || {}).questions || [])[0] || {}).question || 'A question for you' }; kind = 'ask'; }
        else { kind = 'tool'; lastTools = tools; toolTs = rec.timestamp || null; }
        continue;
      }
      const t = textOf(blocks).trim();
      if (t) { text = t; kind = 'prose'; }
    }
  }
  let pending = null;
  if ((kind === 'tool' || kind === 'tool_result') && lastTools) {
    const open = lastTools.find(b => b.id && !resolved.has(b.id));
    if (open) pending = { tool: String(open.name || 'tool').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 40), arg: toolArgument(open.name, open.input), ts: toolTs };
  }
  if (kind === 'ask' && ask && !resolved.has(ask.id)) return { waiting: true, kind: 'ask', question: String(ask.q), ts, cwd, sawReply, pending: null };
  if (kind === 'prose') { const q = lastQuestionLine(text, phrases); if (q) return { waiting: true, kind: 'prose', question: q, ts, cwd, sawReply, pending: null }; }
  return { waiting: false, kind: null, question: null, ts, cwd, sawReply, pending };
}

// Records of a file's tail: the first line is dropped when the read started mid-file; an unparsable last line (still being written) is skipped.
function tailRecords(file, size, bytes, root = null) {
  const r = safefs.readTail(file, { root, maxBytes: bytes });
  const out = [];
  for (const l of r.text.split('\n')) { const s = l.trim(); if (!s || s[0] !== '{') continue; try { out.push(JSON.parse(s)); } catch { /* half-written */ } }
  return out;
}

// Is a process with this id running? EPERM means it exists but belongs to someone else.
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

// The chats whose Claude Code process runs now: a Set of session ids, or null when the sessions folder cannot be used
// (missing, unreadable, or no parsable file) so the caller falls back. Claude Code owns this format; every field is checked.
function liveSessionIds(dir, alive) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return null; }
  const ids = new Set(); let parsed = 0;
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { continue; }
    if (!j || typeof j !== 'object' || typeof j.sessionId !== 'string' || !j.sessionId || !Number.isInteger(j.pid) || j.pid <= 0) continue;
    parsed++;
    let up = false;
    try { up = !!alive(j.pid); } catch { up = false; }
    if (up) ids.add(j.sessionId);
  }
  return parsed ? ids : null;
}

const baseName = p => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
// "C--Users-me-proj" -> "proj" (the encoded folder name cannot tell a dash from a slash, so the cwd of the records is preferred).
const decodeDir = d => String(d || '').split('-').filter(Boolean).pop() || String(d || '');

class Scanner {
  // opts: { root, now()->ms, maxAgeDays=14, minIntervalMs=10000, settleMs=15000, permissionWaitFolder='' (off) }
  constructor(opts) {
    this.o = { maxAgeDays: 14, minIntervalMs: 10000, settleMs: 15000, now: Date.now, ...opts };
    this.cache = new Map();      // file -> { size, mtimeMs, a }
    this.heads = new Map();      // file -> { clear, firstMs }  (the head of a transcript never changes)
    this.last = null; this.lastAt = 0;
    this.stats = { reads: 0, bytes: 0, files: 0, ms: 0 };
    this.incomplete = 0;         // chats of the last scan that could not be judged (end of file too large, or the scan's byte budget ran out)
    this.scanBytes = 0;
  }

  // Only regular .jsonl files, directly inside real project folders that lie inside the projects folder.
  // Normally only the transcripts of chats running now (sessions/<pid>.json next to the projects folder). When that folder
  // cannot be used, the fallback is every chat written in the last 24 h.
  listFiles() {
    const out = [];
    const sdir = this.o.sessionsDir || path.join(path.dirname(this.o.root), 'sessions');
    const live = liveSessionIds(sdir, this.o.pidAlive || pidAlive);
    this.liveMode = live !== null;
    let dirs = [];
    try { dirs = fs.readdirSync(this.o.root, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { return out; }
    const cutoff = live ? -Infinity : this.o.now() - Math.min(this.o.maxAgeDays, 1) * 86400000;
    for (const d of dirs) {
      const dir = path.join(this.o.root, d.name);
      if (!safefs.dirInside(dir, this.o.root)) continue;
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        const n = e.name;
        if (!e.isFile() || !n.endsWith('.jsonl') || n.startsWith('agent-')) continue;     // top level only: sub-agent transcripts are not chats
        if (live && !live.has(n.slice(0, -6))) continue;
        const f = path.join(dir, n);
        try { const st = fs.lstatSync(f); if (st.isFile() && st.mtimeMs >= cutoff) out.push({ file: f, dir: d.name, id: n.slice(0, -6), size: st.size, mtimeMs: st.mtimeMs }); } catch { /* vanished */ }
      }
    }
    return out;
  }

  analyzeFile(f) {
    const c = this.cache.get(f.file);
    const pv = this.o.phrases ? this.o.phrases.version : 0;      // a changed phrase list judges every chat again
    if (c && c.size === f.size && c.mtimeMs === f.mtimeMs && c.pv === pv) { if (c.a.incomplete) this.incomplete++; return c.a; }
    let a = { waiting: false, sawReply: false };
    try {
      const max = this.o.scanBytesMax || SCAN_BYTES_MAX;
      let over = false;
      let bytes = TAIL;
      for (; ; bytes *= 4) {
        const cost = Math.min(f.size, bytes);
        if (this.scanBytes + cost > max) { over = true; break; }       // the budget is checked before the read, not after
        const recs = tailRecords(f.file, f.size, bytes, this.o.root);
        this.stats.reads++; this.stats.bytes += cost; this.scanBytes += cost;
        a = analyze(recs, this.o.phrases);
        if (a.sawReply || bytes >= f.size || bytes >= TAIL_MAX) break;      // grow only while the tail holds no reply
      }
      if (over) { this.incomplete++; return { waiting: false, sawReply: false, incomplete: true }; }   // not remembered: the next scan tries again
      // The end of the file was read to the limit and holds no whole reply: "not waiting" is then not a finding.
      if (!a.sawReply && f.size > Math.min(bytes, TAIL_MAX)) a.incomplete = true;
    } catch { a = { waiting: false, sawReply: false }; }
    if (a.incomplete) this.incomplete++;
    this.cache.set(f.file, { size: f.size, mtimeMs: f.mtimeMs, a, pv });
    return a;
  }

  // Did a /clear start a newer transcript in the same folder right after this one stopped? Then this chat moved on.
  clearedAfter(f, files) {
    for (const g of files) {
      if (g.file === f.file || g.dir !== f.dir || g.mtimeMs <= f.mtimeMs) continue;
      let h = this.heads.get(g.file);
      if (!h) {
        h = { clear: false, firstMs: null };
        const cost = Math.min(g.size, 16384);
        if (this.scanBytes + cost > (this.o.scanBytesMax || SCAN_BYTES_MAX)) { this.incomplete++; continue; }   // head reads count against the same budget
        this.scanBytes += cost; this.stats.bytes += cost;
        try {
          const s = safefs.readHead(g.file, { root: this.o.root, maxBytes: cost, keepPartial: true }).text;
          h.clear = /<command-name>\/clear<\/command-name>/.test(s);
          const m = /"timestamp":"([^"]+)"/.exec(s); h.firstMs = m ? Date.parse(m[1]) : null;
        } catch { /* unreadable */ }
        this.heads.set(g.file, h);
      }
      if (h.clear && h.firstMs != null && h.firstMs >= f.mtimeMs - 60000 && h.firstMs - f.mtimeMs <= 30 * 60000) return true;
    }
    return false;
  }

  // Rows for every waiting chat, longest wait first. force skips the "at most every 10 s" rule.
  scan(force) {
    const now = this.o.now();
    if (!force && this.last && now - this.lastAt < this.o.minIntervalMs) return this.last;
    const t0 = Date.now();
    const all = this.listFiles().sort((a, b) => b.mtimeMs - a.mtimeMs);   // newest first: if the budget runs out, the oldest chats wait
    const files = all.slice(0, this.o.scanFilesMax || SCAN_FILES_MAX);
    const rows = [];
    this.incomplete = all.length - files.length; this.scanBytes = 0;
    for (const f of files) {
      const a = this.analyzeFile(f);
      if (!a.waiting) {
        // A running chat that stopped on a tool call with no result may be at a permission prompt (or just running a long tool).
        const p = a.pending;
        if (p && this.liveMode && this.o.permissionWaitFolder) {
          // Only the wait file decides, and at once: without a live one this is a tool running.
          const w = permissionWait(this.o.permissionWaitFolder, f.id, f.mtimeMs);
          if (w) rows.push({ id: f.id, file: f.file, project: baseName(a.cwd) || decodeDir(f.dir), cwd: a.cwd || '', question: p.tool + (p.arg ? ': ' + p.arg : ''), kind: 'permission', since: w.at, confirmed: true, message: w.message });
        } else if (p && this.liveMode) {
          const at = Date.parse(p.ts || '') || f.mtimeMs;
          if (now - at >= (this.o.permissionWaitMs != null ? this.o.permissionWaitMs : PERMISSION_WAIT_MS)) {
            rows.push({ id: f.id, file: f.file, project: baseName(a.cwd) || decodeDir(f.dir), cwd: a.cwd || '', question: p.tool + (p.arg ? ': ' + p.arg : ''), kind: 'permission', since: at });
          }
        }
        continue;
      }
      const since = Date.parse(a.ts || '') || f.mtimeMs;
      if (a.kind === 'prose' && now - since < this.o.settleMs && now - f.mtimeMs < this.o.settleMs) continue;   // the reply may still be going on
      if (this.clearedAfter(f, files)) continue;
      rows.push({ id: f.id, file: f.file, project: baseName(a.cwd) || decodeDir(f.dir), cwd: a.cwd || '', question: a.question, kind: a.kind, since });
    }
    rows.sort((x, y) => x.since - y.since);
    const live = new Set(files.map(f => f.file));
    for (const k of [...this.cache.keys()]) if (!live.has(k)) this.cache.delete(k);
    for (const k of [...this.heads.keys()]) if (!live.has(k)) this.heads.delete(k);
    this.stats.files = files.length; this.stats.ms = Date.now() - t0;
    this.last = rows; this.lastAt = now;
    return rows;
  }
}

function waitedText(sinceMs, now) {
  const min = Math.max(0, Math.floor((now - sinceMs) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min';
  if (min < 2880) return Math.round(min / 60) + ' h';
  return Math.round(min / 1440) + ' d';
}

// The command that resumes a chat from a terminal (the fallback when VS Code cannot open it). Only a session id of the shape
// Claude Code gives (a UUID) is put into a command; anything else gives null. The chat's folder is never part of the command:
// it comes from transcript text, and quoting it safely differs between PowerShell, Command Prompt and POSIX shells.
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function resumeCommand(row) {
  return row && typeof row.id === 'string' && SESSION_ID.test(row.id) ? `claude --resume ${row.id}` : null;
}

module.exports = { PERMISSION_WAIT_MS, toolArgument, SESSION_ID, pidAlive, liveSessionIds, analyze, lastQuestionLine, tailRecords, Scanner, waitedText, resumeCommand, baseName };
