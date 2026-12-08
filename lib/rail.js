// Ribbon parser.
// Parses a Claude Code session transcript (.jsonl) into prompt-rail rows:
// one row per user prompt, the first line of the final reply to it, and every question
// asked of the user in that turn with its answer (if one followed). No dependencies.
'use strict';
const fs = require('fs');
const path = require('path');
const details = require('./details');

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
  const raw = textOf(c).trim();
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

function parseLines(lines) {
  const prompts = [];
  const askById = new Map();
  let cur = null;

  const startPrompt = (text, rec, lineNo, kind) => {
    // A queued_command attachment and the user record it becomes can both appear; keep one.
    if (cur && cur.text === text && Math.abs(Date.parse(rec.timestamp || 0) - Date.parse(cur.ts || 0)) < 120000) return;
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
      const content = (rec.message && rec.message.content) || [];
      const t = textOf(content).trim();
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
          const qs = (b.input && b.input.questions) || [];
          const q = { id: b.id, items: qs.map(x => ({
            source: 'ask', question: x.question, header: x.header || '',
            options: (x.options || []).map(o => o.label), answer: null, answeredAt: null, line: lineNo })) };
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
    handle(rec, i + 1);
    det.onRecord(rec, cur);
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
  prompts.forEach(p => p.questions.forEach(q => { if (q.answer == null) open.push({ promptIndex: p.index, ...q }); }));
  return { prompts, open };
}

function parseFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const res = parseLines(raw.split('\n'));
  let title = null;
  for (const m of raw.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) title = JSON.parse('"' + m[1] + '"');
  // A stable id per turn (the transcript record uuid, else file:line). The rail patches its page turn by turn on it.
  const base = path.basename(file);
  res.prompts.forEach(p => { p.tid = p.uuid || base + ':' + p.line; });
  return { file, title, bytes: Buffer.byteLength(raw), ...res };
}

// Sessions newest-first across the given project directories.
function listSessions(dirs, limit = 40) {
  const out = [];
  for (const d of dirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const f = path.join(d, n);
      try { const st = fs.statSync(f); out.push({ file: f, id: n.slice(0, -6), mtime: st.mtimeMs, bytes: st.size }); } catch { /* vanished */ }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, limit);
}

// First user prompt, from the head of the file only (labels sessions that have no title).
function firstPrompt(file, maxBytes = 262144) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    const lines = buf.slice(0, n).toString('utf8').split('\n');
    lines.pop();   // the last line may be cut mid-record
    for (const l of lines) {
      let rec; try { rec = JSON.parse(l); } catch { continue; }
      if (rec.type !== 'user') continue;
      const t = userPromptText(rec);
      if (t && t !== '/clear') return t.replace(/\s+/g, ' ').trim();
    }
  } catch { /* unreadable */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  return null;
}

// Every custom title a transcript ever carried.
function sessionTitles(file) {
  const out = new Set();
  try {
    const raw = fs.readFileSync(file, 'utf8');
    for (const m of raw.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) out.add(JSON.parse('"' + m[1] + '"'));
  } catch { /* unreadable = no titles */ }
  return out;
}

// The session's tab name: the custom title (/rename, last one wins); else the auto title Claude
// Code gives an unrenamed tab (ai-title, last one wins). Unrenamed tabs carry only an ai-title,
// so matching on custom titles alone never followed them.
function sessionTitle(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    let title = null, ai = null;
    for (const m of raw.matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) title = m[1];
    if (!title) for (const m of raw.matchAll(/"type":"ai-title","aiTitle":"((?:[^"\\]|\\.)*)"/g)) ai = m[1];
    const t = title || ai;
    return t ? JSON.parse('"' + t + '"') : null;
  } catch { return null; }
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
function sitting(file, { gapMin = 30, hops = 3 } = {}) {
  const parts = [parseFile(file)];
  let head = parts[0];
  for (let h = 0; h < hops; h++) {
    const first = head.prompts[0];
    // Only a window that was CLEARED continues an earlier file; a fresh window never joins.
    if (!first || !first.ts || first.text !== '/clear') break;
    // Match on ANY title either file ever carried: a window renamed after the clear still holds
    // its old title (a window renamed after the clear).
    const names = sessionTitles(head.file);
    if (!names.size) break;
    const startMs = Date.parse(first.ts);
    const dir = path.dirname(head.file);
    const cands = listSessions([dir], 200).filter(s => s.file !== head.file && !parts.some(p => p.file === s.file)
      && s.mtime <= startMs + 60000 && startMs - s.mtime <= gapMin * 60000);
    const prev = cands.find(s => [...sessionTitles(s.file)].some(t => names.has(t)));
    if (!prev) break;
    head = parseFile(prev.file);
    parts.unshift(head);
  }
  const prompts = [], open = [];
  parts.forEach((p, k) => p.prompts.forEach(x => prompts.push({ ...x, part: k, file: p.file })));
  prompts.forEach((p, i) => { p.index = i; });
  // Re-derive open questions across the join: a prose question at the end of one file is
  // answered by the first prompt of the next.
  prompts.forEach((p, i) => p.questions.forEach(q => {
    if ((q.source === 'prose' || q.source === 'ask') && q.answer == null && prompts[i + 1]) { q.answer = prompts[i + 1].text; q.answeredAt = prompts[i + 1].ts; }
    if (q.answer == null) open.push({ promptIndex: i, ...q });
  }));
  return { files: parts.map(p => p.file), title: parts[parts.length - 1].title, prompts, open };
}

// "C:\Users\name" -> "C--Users-name" (Claude Code's project-dir encoding: every character that is not a letter or digit becomes "-").
function projectDirName(ws) { return ws.replace(/[^A-Za-z0-9]/g, '-'); }

module.exports = { matchTab, matchTabAll, firstPrompt, parseLines, parseFile, sitting, listSessions, sessionTitle, projectDirName, proseQuestions, userPromptText };

if (require.main === module) {
  const f = process.argv[2];
  const t0 = Date.now();
  const r = process.argv.includes('--sitting') ? sitting(f) : parseFile(f);
  console.log(JSON.stringify({ files: r.files ? r.files.length : 1, prompts: r.prompts.length, open: r.open.length, ms: Date.now() - t0,
    asks: r.prompts.flatMap(p => p.questions).filter(q => q.source === 'ask').map(q => ({ q: q.question.slice(0, 60), a: q.answer })) }, null, 1));
  for (const p of r.prompts) console.log(`#${p.index} ${p.ts} [${p.kind}] ${p.text.replace(/\s+/g, ' ').slice(0, 80)}\n    -> ${p.replyFirstLine.slice(0, 100)}`);
}
