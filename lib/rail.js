// Ribbon parser.
// Parses a Claude Code session transcript (.jsonl) into prompt-rail rows:
// one row per user prompt, the first line of the final reply to it, and every question
// asked of the user in that turn with its answer (if one followed). No dependencies.
'use strict';
const fs = require('fs');
const path = require('path');
const details = require('./details');
const safefs = require('./safefs');

const TEXT_CAP = 60000;   // one prompt or reply text sent to the page: longer text is cut (the transcript keeps it all)
const cap = t => (t.length > TEXT_CAP ? t.slice(0, TEXT_CAP) + '…' : t);

// Text the harness injects as a "user" record that the user never typed.
const NOT_TYPED_BY_USER = [
  /^<task-notification>/,
  /^<local-command-(caveat|stdout|stderr)>/,
  /^Stop hook feedback:/,
  /^Base directory for this skill:/,
  /^\[Request interrupted/,
  /^<system-reminder>/,
  /^Caveat: /,
];

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(b => b && b.type === 'text').map(b => b.text).join('\n');
}

function isToolResult(content) {
  return Array.isArray(content) && content.some(b => b && b.type === 'tool_result');
}

// "<command-name>/x</command-name> <command-args>y</command-args>" -> "/x y"
function commandText(t) {
  const name = /<command-name>([^<]*)<\/command-name>/.exec(t);
  if (!name) return null;
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(t);
  return (name[1].trim() + ' ' + (args ? args[1].trim() : '')).trim();
}

function userPromptText(rec) {
  if (rec.isMeta || rec.isSidechain) return null;
  const c = rec.message && rec.message.content;
  if (isToolResult(c)) return null;
  const raw = cap(textOf(c).trim());
  if (!raw) return null;
  const cmd = commandText(raw);
  if (cmd !== null) return cmd;
  if (NOT_TYPED_BY_USER.some(re => re.test(raw))) return null;
  return raw;
}

function firstLine(t) {
  const line = String(t || '').split(/\r?\n/).map(s => s.trim()).find(s => s.length > 0);
  return line || '';
}

// Lines of the final reply that ask the user something: a line ending in "?",
// skipping code fences and quoted text.
function proseQuestions(reply) {
  const out = [];
  let fence = false;
  for (const ln of String(reply || '').split(/\r?\n/)) {
    const s = ln.trim();
    if (s.startsWith('```')) { fence = !fence; continue; }
    if (fence || s.startsWith('>')) continue;
    if (/\?\**\s*$/.test(s) && s.length > 8) out.push(s.replace(/^[-*\d.)\s]+/, ''));
  }
  return out;
}

function parseLines(lines, opts) {
  const lineOf = opts && opts.lineOf;
  let skipped = 0;
  const prompts = [];
  const askById = new Map();
  let cur = null;

  const startPrompt = (text, rec, lineNo, kind) => {
    // A queued_command attachment and the user record it becomes can both appear; keep one.
    // Only an attachment and a user record are one prompt; two ordinary prompts with the same words are two.
    if (cur && cur.text === text && (kind === 'mid-turn') !== (cur.kind === 'mid-turn') && Math.abs(Date.parse(rec.timestamp || 0) - Date.parse(cur.ts || 0)) < 120000) return;
    cur = { index: prompts.length, ts: rec.timestamp || null, line: lineNo, kind, text, uuid: rec.uuid || null,
            reply: '', replyLine: null, questions: [], segments: [] };
    prompts.push(cur);
  };

  const det = details.createCollector();
  const handle = (rec, lineNo) => {
    if (rec.isSidechain) return;

    if (rec.type === 'user') {
      const t = userPromptText(rec);
      if (t !== null) { startPrompt(t, rec, lineNo, t.startsWith('/') ? 'command' : 'prompt'); return; }
      // AskUserQuestion answers come back as a tool_result.
      const c = rec.message && rec.message.content;
      if (isToolResult(c)) {
        for (const b of c) {
          if (!b || typeof b !== 'object') continue;
          const q = askById.get(b.tool_use_id);
          if (!q) continue;
          const ans = rec.toolUseResult && rec.toolUseResult.answers;
          if (ans && typeof ans === 'object') {
            for (const item of q.items) if (ans[item.question] !== undefined) item.answer = String(ans[item.question]);
          }
          const rejected = b.is_error || /declined|rejected|did not answer/i.test(textOf(b.content) || String(b.content || ''));
          for (const item of q.items) {
            if (item.answer == null) item.answer = rejected ? null : firstLine(textOf(b.content) || String(b.content || ''));
            item.answeredAt = rec.timestamp || null;
          }
        }
      }
      return;
    }

    if (rec.type === 'attachment' && rec.attachment && rec.attachment.type === 'queued_command') {
      const a = rec.attachment;
      // CLI 2.1.280 stores the prompt as an
      // array of text blocks, not a string — read both forms.
      const ptext = textOf(a.prompt).trim();
      const human = a.origin ? a.origin.kind === 'human' : !/^<task-notification>/.test(ptext);
      if (human && ptext) startPrompt(ptext, rec, lineNo, 'mid-turn');
      return;
    }

    if (rec.type === 'assistant' && cur) {
      const rc = rec.message && rec.message.content;
      const content = Array.isArray(rc) ? rc : typeof rc === 'string' ? [{ type: 'text', text: rc }] : [];
      const t = cap(textOf(content).trim());
      // A message sent mid-turn joins the running turn: the turn's final reply answers it AND
      // every earlier prompt of the same turn.
      // Keep every text and question of the
      // turn IN ORDER, on the prompt that was current when it was written.
      if (t) cur.segments.push({ type: 'text', text: t, line: lineNo, ts: rec.timestamp || null });
      if (t) {
        for (let k = cur.index; k >= 0; k--) {
          prompts[k].reply = t; prompts[k].replyLine = lineNo;
          if (prompts[k].kind !== 'mid-turn') break;
        }
      }
      for (const b of content) {
        if (b && b.type === 'tool_use' && b.name === 'AskUserQuestion') {
          const qs = Array.isArray(b.input && b.input.questions) ? b.input.questions.filter(x => x && typeof x === 'object') : [];
          const q = { id: b.id, items: qs.map(x => ({
            source: 'ask', question: String(x.question == null ? '' : x.question), header: x.header || '',
            options: (Array.isArray(x.options) ? x.options : []).filter(o => o && typeof o === 'object').map(o => o.label), answer: null, answeredAt: null, line: lineNo })) };
          askById.set(b.id, q);
          for (const it of q.items) { cur.segments.push({ type: 'ask', q: cur.questions.length }); cur.questions.push(it); }
        }
      }
    }
  };
  lines.forEach((l, i) => {
    if (!l) return;
    let rec;
    try { rec = JSON.parse(l); } catch { return; }
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) { skipped++; return; }
    // One odd record (valid JSON, unexpected shape) is skipped; the rest of the chat is kept.
    try { handle(rec, lineOf ? lineOf(i) : i + 1); det.onRecord(rec, cur); } catch { skipped++; }
  });

  // Prose questions in each final reply; answered by the next user prompt, open if none followed.
  prompts.forEach((p, k) => {
    const next = prompts[k + 1];
    p.replyFirstLine = firstLine(p.reply);
    // A shared turn reply carries its questions once, on the turn's last prompt.
    if (next && next.kind === 'mid-turn' && next.replyLine === p.replyLine) return;
    for (const q of proseQuestions(p.reply)) {
      p.questions.push({ source: 'prose', question: q, header: '', options: [],
        answer: next ? next.text : null, answeredAt: next ? next.ts : null, line: p.replyLine });
    }
  });

  // A menu (AskUserQuestion) that was declined or typed over in chat comes back as a rejected tool_result, which left
  // answer=null for ever. A later prompt in the same transcript means the menu is over: that prompt is the answer.
  prompts.forEach((p, k) => {
    const next = prompts[k + 1];
    if (!next) return;
    p.questions.forEach(q => { if (q.source === 'ask' && q.answer == null) { q.answer = next.text; q.answeredAt = next.ts; q.answeredInChat = true; } });
  });

  det.finish(prompts);
  const open = [];
  prompts.forEach(p => p.questions.forEach((q, qi) => { if (q.answer == null) open.push({ promptIndex: p.index, qi, ...q }); }));
  return { prompts, open, skipped };
}

// Custom title (last one wins), else the auto title, of the text given.
function titleIn(raw) {
  let title = null, ai = null;
  for (const m of raw.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) title = m[1];
  if (!title) for (const m of raw.matchAll(/"type":"ai-title","aiTitle":"((?:[^"\\]|\\.)*)"/g)) ai = m[1];
  const t = title || ai;
  try { return t ? JSON.parse('"' + t + '"') : null; } catch { return null; }
}

// The parts of a file where titles live: its first 256 KiB and its last 2 MiB (all of it when shorter).
function titleText(file, root) {
  const tail = safefs.readTail(file, { root, maxBytes: safefs.LIMITS.TITLE_TAIL });
  if (!tail.truncated) return tail.text;
  return safefs.readHead(file, { root, maxBytes: safefs.LIMITS.TITLE_HEAD }).text + '\n' + tail.text;
}

// opts: { root } = the projects folder the file must lie in. Only the last 24 MiB of a longer file is parsed; the result then
// carries truncated = { size, read, start } and its line numbers are byte offsets, so a turn keeps its id while the file grows.
function parseFile(file, opts) {
  const root = opts && opts.root || null;
  const r = safefs.readTail(file, { root, maxBytes: safefs.LIMITS.PARSE });
  const lines = r.text.split('\n');
  let lineOf = null;
  if (r.truncated) { let off = r.start; const offs = lines.map(l => { const o = off; off += Buffer.byteLength(l) + 1; return o; }); lineOf = i => offs[i]; }
  const res = parseLines(lines, { lineOf });
  let title = null;
  for (const m of r.text.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) { try { title = JSON.parse('"' + m[1] + '"'); } catch { /* skip */ } }
  if (title == null && r.truncated) { try { const h = safefs.readHead(file, { root, maxBytes: safefs.LIMITS.TITLE_HEAD }).text; for (const m of h.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) { try { title = JSON.parse('"' + m[1] + '"'); } catch { /* skip */ } } } catch { /* unreadable head */ } }
  // A stable id per turn (the transcript record uuid, else file:line). The rail patches its page turn by turn on it.
  const base = path.basename(file);
  res.prompts.forEach(p => { p.tid = p.uuid || base + ':' + p.line; });
  return { file, title, bytes: r.size, truncated: r.truncated ? { size: r.size, read: r.read, start: r.start } : null, ...res };
}

// Sessions newest-first across the given project directories. root: the projects folder; a folder or file that is a link
// leading out of it, a link, or anything that is not a regular file is not a session.
function listSessions(dirs, limit = 40, root = null) {
  const out = [];
  for (const d of dirs) {
    if (root && !safefs.dirInside(d, root)) continue;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const n = e.name;
      if (!n.endsWith('.jsonl') || !e.isFile()) continue;
      const f = path.join(d, n);
      try { const st = fs.lstatSync(f); if (st.isFile()) out.push({ file: f, id: n.slice(0, -6), mtime: st.mtimeMs, bytes: st.size }); } catch { /* vanished */ }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, limit);
}

// First user prompt, from the head of the file only (labels sessions that have no title).
function firstPrompt(file, maxBytes = 262144, root = null) {
  try {
    const h = safefs.readHead(file, { root, maxBytes: Math.min(maxBytes, safefs.LIMITS.HEAD) });
    for (const l of h.text.split('\n')) {
      let rec; try { rec = JSON.parse(l); } catch { continue; }
      if (!rec || typeof rec !== 'object' || rec.type !== 'user') continue;
      const t = userPromptText(rec);
      if (t && t !== '/clear') return t.replace(/\s+/g, ' ').trim();
    }
  } catch { /* unreadable or not allowed */ }
  return null;
}

// Every custom title a transcript carried (first 256 KiB and last 2 MiB).
function sessionTitles(file, root = null) {
  const out = new Set();
  try { for (const m of titleText(file, root).matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) { try { out.add(JSON.parse('"' + m[1] + '"')); } catch { /* skip */ } } } catch { /* unreadable = no titles */ }
  return out;
}

// The session's tab name: the custom title (/rename, last one wins); else the auto title Claude
// Code gives an unrenamed tab (ai-title, last one wins). Unrenamed tabs carry only an ai-title,
// so matching on custom titles alone never followed them.
function sessionTitle(file, root = null) {
  try { return titleIn(titleText(file, root)); } catch { return null; }
}

// Which session does a chat tab show?
// Claude Code shortens long tab labels to 24 characters + "…" (for example
// label="Fix the login bug in th…"), so an exact compare never matched a long title. A label
// ending in "…" matches any name that starts with the part before it. `names(s)` gives the names a
// session can carry (its title). Sessions arrive newest first, so the newest match wins.
function matchTab(label, sessions, names) {
  return matchTabAll(label, sessions, names)[0] || null;
}

// Every session the label can mean, newest first.
function matchTabAll(label, sessions, names) {
  const l = String(label || '').trim();
  if (!l) return [];
  const cut = /[……]$/.test(l) ? l.replace(/[……]+$/, '').trimEnd() : null;
  const hit = n => n && (n === l || (cut && n.startsWith(cut)));
  return sessions.filter(s => names(s).some(hit));
}

// A /clear starts a new transcript file in the same window. Follow the window back:
// prepend the newest older session in the same directory with the same title whose last
// write is within gapMin of this session's first prompt. At most `hops` files.
function sitting(file, { gapMin = 30, hops = 3, root = null } = {}) {
  const parts = [parseFile(file, { root })];
  let head = parts[0];
  for (let h = 0; h < hops; h++) {
    const first = head.prompts[0];
    // Only a window that was CLEARED continues an earlier file; a fresh window never joins.
    if (!first || !first.ts || first.text !== '/clear') break;
    // Match on ANY title either file ever carried: a window renamed after the clear still holds
    // its old title (a window renamed after the clear).
    const names = sessionTitles(head.file, root);
    if (!names.size) break;
    const startMs = Date.parse(first.ts);
    const dir = path.dirname(head.file);
    const cands = listSessions([dir], 200, root).filter(s => s.file !== head.file && !parts.some(p => p.file === s.file)
      && s.mtime <= startMs + 60000 && startMs - s.mtime <= gapMin * 60000);
    const prev = cands.find(s => [...sessionTitles(s.file, root)].some(t => names.has(t)));
    if (!prev) break;
    head = parseFile(prev.file, { root });
    parts.unshift(head);
  }
  const prompts = [], open = [];
  parts.forEach((p, k) => p.prompts.forEach(x => prompts.push({ ...x, part: k, file: p.file })));
  prompts.forEach((p, i) => { p.index = i; });
  // Re-derive open questions across the join: a prose question at the end of one file is
  // answered by the first prompt of the next.
  prompts.forEach((p, i) => p.questions.forEach((q, qi) => {
    if ((q.source === 'prose' || q.source === 'ask') && q.answer == null && prompts[i + 1]) { q.answer = prompts[i + 1].text; q.answeredAt = prompts[i + 1].ts; }
    if (q.answer == null) open.push({ promptIndex: i, qi, ...q });
  }));
  return { files: parts.map(p => p.file), title: parts[parts.length - 1].title, prompts, open, truncated: parts.map(p => p.truncated).filter(Boolean).pop() || null, skipped: parts.reduce((a, p) => a + (p.skipped || 0), 0) };
}

// The page draws every prompt it is sent, so a chat with thousands of prompts is cut to its last MAX_PROMPTS (indexes are
// renumbered from 0; the result says how many there were). A hung page was seen with a 30 MB chat of 7,500 prompts.
const MAX_PROMPTS = 800;
function limitPrompts(data, max = MAX_PROMPTS) {
  const n = data.prompts.length;
  if (n <= max) return data;
  const cut = n - max;
  const prompts = data.prompts.slice(cut).map((p, i) => ({ ...p, index: i }));
  const open = (data.open || []).filter(o => o.promptIndex >= cut).map(o => ({ ...o, promptIndex: o.promptIndex - cut }));
  return { ...data, prompts, open, cutPrompts: { total: n, shown: max } };
}

// "C:\Users\name" -> "C--Users-name" (Claude Code's project-dir encoding: every character that is not a letter or digit becomes "-").
function projectDirName(ws) { return ws.replace(/[^A-Za-z0-9]/g, '-'); }

module.exports = { MAX_PROMPTS, limitPrompts, matchTab, matchTabAll, firstPrompt, parseLines, parseFile, sitting, listSessions, sessionTitle, projectDirName, proseQuestions, userPromptText };

if (require.main === module) {
  const f = process.argv[2];
  const t0 = Date.now();
  const r = process.argv.includes('--sitting') ? sitting(f) : parseFile(f);
  console.log(JSON.stringify({ files: r.files ? r.files.length : 1, prompts: r.prompts.length, open: r.open.length, ms: Date.now() - t0,
    asks: r.prompts.flatMap(p => p.questions).filter(q => q.source === 'ask').map(q => ({ q: q.question.slice(0, 60), a: q.answer })) }, null, 1));
  for (const p of r.prompts) console.log(`#${p.index} ${p.ts} [${p.kind}] ${p.text.replace(/\s+/g, ' ').slice(0, 80)}\n    -> ${p.replyFirstLine.slice(0, 100)}`);
}
