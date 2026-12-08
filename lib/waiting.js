// Feature 3 (pure part): which Claude Code chats on this machine are waiting on you?
// A chat is waiting when its last turn ended in a question to you (a menu question, or a final line of the reply that ends in
// a question mark) and no user turn follows. Source: Claude Code's own transcript files under the projects folder, nothing else.
// Cost is bounded: only the tail of a file is read (it grows only if the tail holds no reply), a file that did not change
// (size + mtime) is not read again, and a scan repeats at most every minIntervalMs. No network, no vscode.
'use strict';
const fs = require('fs');
const path = require('path');

const TAIL = 256 * 1024, TAIL_MAX = 4 * 1024 * 1024;

// The reply's final line that ends in "?", ignoring code fences and quotes. null when the reply does not end on a question.
function lastQuestionLine(text) {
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
  return /\?$/.test(plain) && plain.length >= 3 ? last.replace(/^[-*\d.)\s]+/, '').replace(/\*\*/g, '') : null;
}

const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '');
const NOT_TYPED = [/^<task-notification>/, /^<local-command-(caveat|stdout|stderr)>/, /^Stop hook feedback:/, /^Base directory for this skill:/, /^<system-reminder>/, /^Caveat: /];

// Walk the records of a transcript (or its tail) in order and say where the chat stands.
// Returns { waiting, kind: 'ask'|'prose'|null, question, ts, cwd, sawReply }.
function analyze(records) {
  let kind = null, text = null, ts = null, cwd = null, sawReply = false, ask = null;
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
        else kind = 'tool';
        continue;
      }
      const t = textOf(blocks).trim();
      if (t) { text = t; kind = 'prose'; }
    }
  }
  if (kind === 'ask' && ask && !resolved.has(ask.id)) return { waiting: true, kind: 'ask', question: String(ask.q), ts, cwd, sawReply };
  if (kind === 'prose') { const q = lastQuestionLine(text); if (q) return { waiting: true, kind: 'prose', question: q, ts, cwd, sawReply }; }
  return { waiting: false, kind: null, question: null, ts, cwd, sawReply };
}

// Records of a file's tail: the first line is dropped when the read started mid-file; an unparsable last line (still being written) is skipped.
function tailRecords(file, size, bytes) {
  const n = Math.min(size, bytes);
  const fd = fs.openSync(file, 'r');
  let buf;
  try { buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n); } finally { fs.closeSync(fd); }
  const lines = buf.toString('utf8').split('\n');
  if (n < size) lines.shift();
  const out = [];
  for (const l of lines) { const s = l.trim(); if (!s || s[0] !== '{') continue; try { out.push(JSON.parse(s)); } catch { /* half-written */ } }
  return out;
}

const baseName = p => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
// "C--Users-me-proj" -> "proj" (the encoded folder name cannot tell a dash from a slash, so the cwd of the records is preferred).
const decodeDir = d => String(d || '').split('-').filter(Boolean).pop() || String(d || '');

class Scanner {
  // opts: { root, now()->ms, maxAgeDays=14, minIntervalMs=10000, settleMs=15000 }
  constructor(opts) {
    this.o = { maxAgeDays: 14, minIntervalMs: 10000, settleMs: 15000, now: Date.now, ...opts };
    this.cache = new Map();      // file -> { size, mtimeMs, a }
    this.heads = new Map();      // file -> { clear, firstMs }  (the head of a transcript never changes)
    this.last = null; this.lastAt = 0;
    this.stats = { reads: 0, bytes: 0, files: 0, ms: 0 };
  }

  listFiles() {
    const out = [];
    let dirs = [];
    try { dirs = fs.readdirSync(this.o.root, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { return out; }
    const cutoff = this.o.now() - this.o.maxAgeDays * 86400000;
    for (const d of dirs) {
      const dir = path.join(this.o.root, d.name);
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (!n.endsWith('.jsonl') || n.startsWith('agent-')) continue;     // top level only: sub-agent transcripts are not chats
        const f = path.join(dir, n);
        try { const st = fs.statSync(f); if (st.mtimeMs >= cutoff) out.push({ file: f, dir: d.name, id: n.slice(0, -6), size: st.size, mtimeMs: st.mtimeMs }); } catch { /* vanished */ }
      }
    }
    return out;
  }

  analyzeFile(f) {
    const c = this.cache.get(f.file);
    if (c && c.size === f.size && c.mtimeMs === f.mtimeMs) return c.a;
    let a = { waiting: false, sawReply: false };
    try {
      for (let bytes = TAIL; ; bytes *= 4) {
        const recs = tailRecords(f.file, f.size, bytes);
        this.stats.reads++; this.stats.bytes += Math.min(f.size, bytes);
        a = analyze(recs);
        if (a.sawReply || bytes >= f.size || bytes >= TAIL_MAX) break;      // grow only while the tail holds no reply
      }
    } catch { a = { waiting: false, sawReply: false }; }
    this.cache.set(f.file, { size: f.size, mtimeMs: f.mtimeMs, a });
    return a;
  }

  // Did a /clear start a newer transcript in the same folder right after this one stopped? Then this chat moved on.
  clearedAfter(f, files) {
    for (const g of files) {
      if (g.file === f.file || g.dir !== f.dir || g.mtimeMs <= f.mtimeMs) continue;
      let h = this.heads.get(g.file);
      if (!h) {
        h = { clear: false, firstMs: null };
        try {
          const fd = fs.openSync(g.file, 'r'); const b = Buffer.alloc(Math.min(g.size, 16384));
          try { fs.readSync(fd, b, 0, b.length, 0); } finally { fs.closeSync(fd); }
          const s = b.toString('utf8'); h.clear = /<command-name>\/clear<\/command-name>/.test(s);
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
    const files = this.listFiles();
    const rows = [];
    for (const f of files) {
      const a = this.analyzeFile(f);
      if (!a.waiting) continue;
      const since = Date.parse(a.ts || '') || f.mtimeMs;
      if (a.kind === 'prose' && now - since < this.o.settleMs && now - f.mtimeMs < this.o.settleMs) continue;   // the reply may still be going on
      if (this.clearedAfter(f, files)) continue;
      rows.push({ id: f.id, file: f.file, project: baseName(a.cwd) || decodeDir(f.dir), cwd: a.cwd || '', question: a.question, kind: a.kind, since });
    }
    rows.sort((x, y) => x.since - y.since);
    for (const k of [...this.cache.keys()]) if (!files.some(f => f.file === k)) this.cache.delete(k);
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

// The command that resumes a chat from a terminal (the fallback when VS Code cannot open it).
function resumeCommand(row) {
  const cd = row.cwd ? (/^[A-Za-z]:|\\/.test(row.cwd) ? `cd /d "${row.cwd}" && ` : `cd "${row.cwd}" && `) : '';
  return `${cd}claude --resume ${row.id}`;
}

module.exports = { analyze, lastQuestionLine, tailRecords, Scanner, waitedText, resumeCommand, baseName };
