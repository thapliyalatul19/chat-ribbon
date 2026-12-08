// Invented Claude Code chat history for tests and for the walk kit. Nothing here comes from a real chat.
// build({ root, workspace, now }) writes a projects folder under `root` and returns what it made.
// Layout: root/<encoded workspace>/  one long chat in two files (a /clear in the middle, same title)
//         root/walk-api/            chat B, waiting on a menu question
//         root/walk-docs/           chat C, waiting on a plain question
//         root/decisions.jsonl      three open questions, one answered
'use strict';
const fs = require('fs'), path = require('path');
const rail = require('../lib/rail');

const TITLE = 'Invoice tool: walk-through chat';
const iso = ms => new Date(ms).toISOString();
const txt = s => ({ type: 'text', text: s });
const U = (ms, text, extra) => JSON.stringify({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: text }, ...(extra || {}) });
const A = (ms, content, extra) => JSON.stringify({ type: 'assistant', timestamp: iso(ms), message: { role: 'assistant', content, stop_reason: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' }, ...(extra || {}) });
const R = (ms, id, type, isErr) => JSON.stringify({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', ...(isErr ? { is_error: true } : {}) }] }, toolUseResult: { type } });
const title = t => JSON.stringify({ type: 'custom-title', customTitle: t });

const TOPICS = ['the invoice total', 'the tax column', 'the date format', 'the PDF export', 'the customer list', 'the rounding rule', 'the email template',
  'the late-fee note', 'the currency symbol', 'the print layout', 'the search box', 'the empty state', 'the save button', 'the undo step', 'the help page'];
const LONG = n => Array.from({ length: n }, (_, i) => `Line ${i + 1} of a long invented reply that explains one more detail of the change.`).join('\n');

function chatLines(ws, startMs, count, first, startN) {
  const L = []; let t = startMs;
  const mk = i => {
    const n = startN + i, topic = TOPICS[n % TOPICS.length];
    const base = t; t += 120000;
    const prompt = `Prompt ${n + 1}: please change ${topic}`;
    const file = ws + '\\src\\' + topic.replace(/the /, '').replace(/ /g, '-') + '.js';
    L.push(U(base, prompt));
    if (n % 6 === 2) {                                         // a turn that edits files
      L.push(A(base + 20000, [{ type: 'tool_use', id: 'e' + n, name: 'Edit', input: { file_path: file } }])); L.push(R(base + 30000, 'e' + n, 'update'));
      L.push(A(base + 40000, [{ type: 'tool_use', id: 'w' + n, name: 'Write', input: { file_path: ws + '\\src\\new-' + n + '.js' } }])); L.push(R(base + 50000, 'w' + n, 'create'));
      L.push(A(base + 60000, [txt(`Done: edited ${topic} and added a new file.`)]));
    } else if (n % 11 === 4) {                                 // a very long reply (it folds)
      L.push(A(base + 30000, [txt(LONG(160))]));
    } else if (n % 5 === 1) {                                  // a short reply
      L.push(A(base + 20000, [txt('Done.')]));
    } else {
      L.push(A(base + 20000, [txt(`Changed ${topic}. The first line of the reply is this one.\nA second line gives one more detail, and a third closes it.`)]));
    }
    return n;
  };
  if (first) L.push(title(TITLE));
  for (let i = 0; i < count; i++) mk(i);
  return { lines: L, endMs: t };
}

function build({ root, workspace, now = Date.now() }) {
  fs.mkdirSync(root, { recursive: true });
  const dir = path.join(root, rail.projectDirName(workspace));
  fs.mkdirSync(dir, { recursive: true });
  const ws = workspace;
  const out = { root, dir, files: {} };

  // Part 1: 20 prompts, ending 2 hours ago, in the first file.
  const p1Start = now - 3 * 3600000;
  const p1 = chatLines(ws, p1Start, 20, true, 0);
  const f1 = path.join(dir, 'aaaaaaaa-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(f1, p1.lines.join('\n') + '\n');
  fs.utimesSync(f1, new Date(p1.endMs), new Date(p1.endMs));
  out.files.part1 = f1;

  // Part 2: starts with /clear 10 minutes later, same title, 26 more prompts incl. the special turns.
  const p2Start = p1.endMs + 10 * 60000;
  const L = [title(TITLE), U(p2Start, '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>'), A(p2Start + 1000, [txt('Context cleared.')])];
  let t = p2Start + 120000;
  const body = chatLines(ws, t, 20, false, 20); L.push(...body.lines); t = body.endMs;
  // an interrupted turn
  L.push(U(t, 'Prompt 41: rewrite the whole export module'));
  L.push(A(t + 20000, [{ type: 'tool_use', id: 'i1', name: 'Read', input: { file_path: ws + '\\src\\export.js' } }]));
  L.push(R(t + 30000, 'i1', 'text'));
  L.push(JSON.stringify({ type: 'user', timestamp: iso(t + 40000), message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }));
  t += 120000;
  // an error turn
  L.push(U(t, 'Prompt 42: check the server status')); L.push(A(t + 20000, [txt('API Error: 529 overloaded')], { isApiErrorMessage: true })); t += 120000;
  // a turn that ends in a menu question, answered in chat
  L.push(U(t, 'Prompt 43: which layout should the invoice page use'));
  L.push(A(t + 20000, [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which layout for the invoice page?', header: 'Layout', options: [{ label: 'Compact' }, { label: 'Wide' }] }] } }]));
  L.push(JSON.stringify({ type: 'user', timestamp: iso(t + 40000), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'Compact' }] }, toolUseResult: { answers: { 'Which layout for the invoice page?': 'Compact' } } }));
  L.push(A(t + 60000, [txt('Using the compact layout.')])); t += 120000;
  // a turn that ends in a plain question, answered by the next prompt
  L.push(U(t, 'Prompt 44: tidy the footer')); L.push(A(t + 20000, [txt('The footer has two styles.\nShould I keep the grey one?')])); t += 120000;
  L.push(U(t, 'Prompt 45: yes keep the grey one')); L.push(A(t + 20000, [txt('Kept the grey footer.')])); t += 120000;
  L.push(U(t, 'Prompt 46: last check of everything')); L.push(A(t + 20000, [txt('Everything is in place.')]));
  const f2 = path.join(dir, 'aaaaaaaa-0000-4000-8000-000000000002.jsonl');
  fs.writeFileSync(f2, L.join('\n') + '\n');
  const end2 = Math.min(now - 60000, t + 40000);
  fs.utimesSync(f2, new Date(end2), new Date(end2));
  out.files.part2 = f2; out.longCount = 46 + 1;   // 46 prompts plus the /clear command row

  // Chat B: waiting on a menu question. Chat C: waiting on a plain question.
  const dB = path.join(root, 'walk-api'), dC = path.join(root, 'walk-docs');
  fs.mkdirSync(dB, { recursive: true }); fs.mkdirSync(dC, { recursive: true });
  const cwdB = 'C:\\walk\\walk-api', cwdC = 'C:\\walk\\walk-docs';
  const withCwd = (s, cwd) => s.replace(/^\{/, `{"cwd":${JSON.stringify(cwd)},`);
  const tb = now - 25 * 60000, tc = now - 3 * 3600000;
  const fB = path.join(dB, 'bbbbbbbb-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(fB, [U(tb, 'add a rate limit to the api'), A(tb + 30000, [{ type: 'tool_use', id: 'qb', name: 'AskUserQuestion', input: { questions: [{ question: 'Which limit should the API use?', header: 'Limit', options: [{ label: '60 per minute' }, { label: '600 per minute' }] }] } }])].map(s => withCwd(s, cwdB)).join('\n') + '\n');
  const fC = path.join(dC, 'cccccccc-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(fC, [U(tc, 'update the docs for the new flag'), A(tc + 30000, [txt('I updated the flag table.\nShould I also add an example to the quick start?')])].map(s => withCwd(s, cwdC)).join('\n') + '\n');
  fs.utimesSync(fB, new Date(tb + 30000), new Date(tb + 30000)); fs.utimesSync(fC, new Date(tc + 30000), new Date(tc + 30000));
  out.files.waitingB = fB; out.files.waitingC = fC; out.cwdB = cwdB; out.cwdC = cwdC;

  // Decision file: 3 open, 1 answered (a minute ago, no read line yet).
  const d = [
    { id: 'walk-1', state: 'open', question: 'The nightly export finished with 3 warnings. Publish it anyway?', asker: 'Export job', asked_at: iso(now - 50 * 60000), blocks: 'Monday report', options: [{ key: 'publish', label: 'Publish with a warning note', recommended: true }, { key: 'hold', label: 'Hold until fixed' }] },
    { id: 'walk-2', state: 'open', question: 'Which colour should the new status badge use?', asker: 'Design helper', asked_at: iso(now - 40 * 60000), options: ['Green', 'Blue', 'Grey'] },
    { id: 'walk-3', state: 'open', question: 'Delete the three old test environments?', asker: 'Cleanup script', asked_at: iso(now - 30 * 60000), blocks: 'Disk space', options: [{ key: 'yes', label: 'Delete them' }, { key: 'no', label: 'Keep them', recommended: true }] },
    { id: 'walk-4', state: 'open', question: 'Rename the report file?', asker: 'Report job', asked_at: iso(now - 20 * 60000), options: ['Yes', 'No'] },
    { id: 'walk-4', state: 'answered', answer: 'Yes', answered_at: iso(now - 60000), answered_by: 'chat-ribbon' },
  ];
  out.decisionFile = path.join(root, 'decisions.jsonl');
  fs.writeFileSync(out.decisionFile, d.map(x => JSON.stringify(x)).join('\n') + '\n');
  out.title = TITLE;
  return out;
}

module.exports = { build, TITLE };
if (require.main === module) { const r = build({ root: process.argv[2], workspace: process.argv[3] }); console.log(JSON.stringify(r, null, 1)); }
