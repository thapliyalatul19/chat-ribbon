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
// budget = { left } (bytes): shared by every read of one /clear-chain lookup; a read that would not fit is not made.
const charge = (budget, n) => { if (budget) budget.left -= n; };
function titleText(file, root, budget) {
  if (budget && budget.left < safefs.LIMITS.TITLE_HEAD) throw new Error('read budget used up');
  const tail = safefs.readTail(file, { root, maxBytes: budget ? Math.min(safefs.LIMITS.TITLE_TAIL, budget.left) : safefs.LIMITS.TITLE_TAIL });
  charge(budget, tail.read);
  if (!tail.truncated) return tail.text;
  // The head read is checked against the shared budget before it is made, like every other read.
  if (budget && budget.left < safefs.LIMITS.TITLE_HEAD) return tail.text;
  const head = safefs.readHead(file, { root, maxBytes: safefs.LIMITS.TITLE_HEAD });
  charge(budget, head.read);
  return head.text + '\n' + tail.text;
}

// opts: { root } = the projects folder the file must lie in. Only the last 24 MiB of a longer file is parsed; the result then
// carries truncated = { size, read, start } and its line numbers are byte offsets, so a turn keeps its id while the file grows.
function parseFile(file, opts) {
  const root = opts && opts.root || null;
  const budget = opts && opts.budget || null;
  const r = safefs.readTail(file, { root, maxBytes: budget ? Math.max(0, Math.min(safefs.LIMITS.PARSE, budget.left)) : safefs.LIMITS.PARSE });
  charge(budget, r.read);
  const lines = r.text.split('\n');
  let lineOf = null;
  if (r.truncated) { let off = r.start; const offs = lines.map(l => { const o = off; off += Buffer.byteLength(l) + 1; return o; }); lineOf = i => offs[i]; }
  const res = parseLines(lines, { lineOf });
  let title = null;
  for (const m of r.text.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) { try { title = JSON.parse('"' + m[1] + '"'); } catch { /* skip */ } }
  if (title == null && r.truncated && !(budget && budget.left < safefs.LIMITS.TITLE_HEAD)) { try { const hr = safefs.readHead(file, { root, maxBytes: safefs.LIMITS.TITLE_HEAD }); charge(budget, hr.read); const h = hr.text; for (const m of h.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) { try { title = JSON.parse('"' + m[1] + '"'); } catch { /* skip */ } } } catch { /* unreadable head */ } }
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
function sessionTitles(file, root = null, budget = null) {
  const out = new Set();
  try { for (const m of titleText(file, root, budget).matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) { try { out.add(JSON.parse('"' + m[1] + '"')); } catch { /* skip */ } } } catch { /* unreadable = no titles */ }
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
const CHAIN_BUDGET = 32 * safefs.MiB;   // every byte read to follow one window back (parses and title lookups together)

// The file a cleared chat continues, or null. first = { text, ts } of `file`'s first prompt; seen = files already used.
function previousPart(file, first, { gapMin, root, budget, seen }) {
  // Only a window that was CLEARED continues an earlier file; a fresh window never joins.
  if (!first || !first.ts || first.text !== '/clear') return null;
  // Match on ANY title either file ever carried: a window renamed after the clear still holds its old title.
  const names = sessionTitles(file, root, budget);
  if (!names.size) return null;
  const startMs = Date.parse(first.ts);
  const cands = listSessions([path.dirname(file)], 200, root).filter(s => s.file !== file && !seen.has(s.file)
    && s.mtime <= startMs + 60000 && startMs - s.mtime <= gapMin * 60000);
  return cands.find(s => [...sessionTitles(s.file, root, budget)].some(t => names.has(t))) || null;
}

// The first prompt of a file from its head only (256 KiB). A file too long to be parsed whole has none here, the same as in
// sitting() (its parse starts mid-file).
function firstOf(file, root, budget) {
  if (!safefs.checkedFile(file, root)) return null;
  let size = 0; try { size = fs.statSync(file).size; } catch { return null; }
  if (!size || size > safefs.LIMITS.PARSE || (budget && budget.left < safefs.LIMITS.HEAD)) return null;
  const h = safefs.readHead(file, { root, maxBytes: safefs.LIMITS.HEAD });
  charge(budget, h.read);
  const p = parseLines(h.text.split('\n'), {}).prompts[0];
  return p ? { text: p.text, ts: p.ts } : null;
}

// The files a chat is made of (earlier parts first), found from file heads and titles only, no whole-file parse. For telling
// whether two hits are one conversation. Needs the projects folder: without it nothing is read.
function chainFiles(file, { gapMin = 30, hops = 3, root = null, budget = null } = {}) {
  if (!root) return [file];
  const files = [file], seen = new Set([file]);
  let cur = file;
  for (let h = 0; h < hops; h++) {
    let prev = null;
    try { prev = previousPart(cur, firstOf(cur, root, budget), { gapMin, root, budget, seen }); } catch { prev = null; }
    if (!prev) break;
    files.unshift(prev.file); seen.add(prev.file); cur = prev.file;
  }
  return files;
}

function sitting(file, { gapMin = 30, hops = 3, root = null, budget = { left: CHAIN_BUDGET } } = {}) {
  const parts = [parseFile(file, { root, budget })];
  let head = parts[0];
  for (let h = 0; h < hops; h++) {
    if (budget.left < safefs.LIMITS.HEAD) break;                  // the work budget is used up: the chat shows what was read
    let prev = null;
    try { prev = previousPart(head.file, head.prompts[0], { gapMin, root, budget, seen: new Set(parts.map(p => p.file)) }); } catch { prev = null; }
    if (!prev) break;
    head = parseFile(prev.file, { root, budget });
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
const MAX_PROMPT_BYTES = 8 * safefs.MiB;    // and no more than this much prompt and reply text in one message to the page
const bytesOf = x => Buffer.byteLength(JSON.stringify(x));
const ENVELOPE = 4096;            // room kept for the rest of the message (title, file list, brackets)

// One turn longer than the whole limit: keep its start (text and questions in order), cut the rest, and say so in the text the
// view draws. `room` = the bytes the turn may take, its questions and their open copies included.
function shortenTurn(p, openOf, room) {
  const mark = n => ({ type: 'text', text: `… This turn was shortened here: the first ${n.kept} of ${n.total} parts are shown. The transcript has all of it.`, line: null, ts: null });
  const segs = p.segments || [];
  const base = { ...p, reply: '', segments: [], questions: [], shortened: { kept: segs.length, total: segs.length } };
  let used = bytesOf(base) + bytesOf(mark({ kept: 99999, total: 99999 })) + 64;
  const outSegs = [], outQs = [], qmap = new Map();
  let kept = 0, lastText = '';
  for (const sg of segs) {
    if (sg.type === 'ask') {
      const q = p.questions[sg.q]; if (!q) { kept++; continue; }
      const cost = bytesOf(sg) + bytesOf(q) + (q.answer == null ? bytesOf({ promptIndex: 0, qi: 0, ...q }) : 0) + 16;
      if (used + cost > room) break;
      used += cost; qmap.set(sg.q, outQs.length); outSegs.push({ type: 'ask', q: outQs.length }); outQs.push(q); kept++;
    } else {
      const cost = bytesOf(sg) + 2;
      if (used + cost <= room) { used += cost; outSegs.push(sg); lastText = sg.text; kept++; continue; }
      // The part that does not fit whole: keep as much of its start as fits (when it is worth showing).
      const spare = room - used - 200;
      if (spare > 2048) {
        let n = Math.min(sg.text.length, spare);
        let cut = { ...sg, text: sg.text.slice(0, n) + '…' };
        while (n > 0 && bytesOf(cut) + 2 > room - used) { n = Math.floor(n * 0.9); cut = { ...sg, text: sg.text.slice(0, n) + '…' }; }
        if (n > 0) { used += bytesOf(cut) + 2; outSegs.push(cut); lastText = cut.text; }
      }
      break;
    }
  }
  // Questions that came from the reply's prose carry no segment: keep them while they fit.
  p.questions.forEach((q, qi) => {
    if (q.source !== 'prose') return;
    const cost = bytesOf(q) + (q.answer == null ? bytesOf({ promptIndex: 0, qi: 0, ...q }) : 0) + 16;
    if (used + cost > room) return;
    used += cost; qmap.set(qi, outQs.length); outQs.push(q);
  });
  const total = segs.length, shown = Math.min(kept, total);
  outSegs.push(mark({ kept: shown, total }));
  const open = (openOf || []).filter(o => qmap.has(o.qi)).map(o => ({ ...o, qi: qmap.get(o.qi) }));
  return { prompt: { ...p, reply: lastText.slice(0, 2000), segments: outSegs, questions: outQs, shortened: { kept: shown, total } }, open };
}

function limitPrompts(data, max = MAX_PROMPTS, maxBytes = MAX_PROMPT_BYTES) {
  const n = data.prompts.length;
  if (!n) return data;
  const openBy = new Map();                                    // promptIndex -> its open copies (they travel in the same message)
  (data.open || []).forEach(o => { if (!openBy.has(o.promptIndex)) openBy.set(o.promptIndex, []); openBy.get(o.promptIndex).push(o); });
  const budget = Math.max(1024, maxBytes - ENVELOPE);
  const costOf = i => bytesOf(data.prompts[i]) + (openBy.get(data.prompts[i].index) || []).reduce((a, o) => a + bytesOf(o) + 1, 0) + 1;
  let keep = Math.min(n, max), bytes = 0, shortened = null;
  for (let i = n - 1; i >= n - keep; i--) {                    // newest first: the last prompts are the ones kept
    const c = costOf(i);
    if (i === n - 1 && c > budget) {                           // the newest turn alone is over the limit: keep a bounded start of it
      shortened = shortenTurn(data.prompts[i], openBy.get(data.prompts[i].index), budget);
      keep = 1; break;
    }
    bytes += c;
    if (bytes > budget) { keep = n - 1 - i; break; }
  }
  if (keep >= n && !shortened) return data;
  const cut = n - keep;
  let prompts = data.prompts.slice(cut).map((p, i) => ({ ...p, index: i }));
  let open = (data.open || []).filter(o => o.promptIndex >= cut).map(o => ({ ...o, promptIndex: o.promptIndex - cut }));
  if (shortened) {
    prompts = [{ ...shortened.prompt, index: 0 }];
    open = shortened.open.map(o => ({ ...o, promptIndex: 0 }));
  }
  const res = { ...data, prompts, open };
  if (cut > 0) res.cutPrompts = { total: n, shown: keep };
  return res;
}

// "C:\Users\name" -> "C--Users-name" (Claude Code's project-dir encoding: every character that is not a letter or digit becomes "-").
function projectDirName(ws) { return ws.replace(/[^A-Za-z0-9]/g, '-'); }

module.exports = { MAX_PROMPTS, MAX_PROMPT_BYTES, CHAIN_BUDGET, chainFiles, sessionTitles, limitPrompts, matchTab, matchTabAll, firstPrompt, parseLines, parseFile, sitting, listSessions, sessionTitle, projectDirName, proseQuestions, userPromptText };

if (require.main === module) {
  const f = process.argv[2];
  const t0 = Date.now();
  const r = process.argv.includes('--sitting') ? sitting(f) : parseFile(f);
  console.log(JSON.stringify({ files: r.files ? r.files.length : 1, prompts: r.prompts.length, open: r.open.length, ms: Date.now() - t0,
    asks: r.prompts.flatMap(p => p.questions).filter(q => q.source === 'ask').map(q => ({ q: q.question.slice(0, 60), a: q.answer })) }, null, 1));
  for (const p of r.prompts) console.log(`#${p.index} ${p.ts} [${p.kind}] ${p.text.replace(/\s+/g, ' ').slice(0, 80)}\n    -> ${p.replyFirstLine.slice(0, 100)}`);
}
