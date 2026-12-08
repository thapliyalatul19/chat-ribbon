// Draws the 0.3.0 screenshots from the extension's own pages in headless Chrome or Edge, with invented content.
// Not from a running VS Code window. Run: node scripts/make-screenshots.js   (writes images/*.png)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const { findBrowser } = require('../tests/browser');
const { railPage } = require('../tests/pagebuilder');
const rail = require('../lib/rail');
const details = require('../lib/details');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(f, 'utf8');
const exe = findBrowser(); if (!exe) { console.log('no Chrome or Edge found'); process.exit(1); }

function shot(html, file, w, h) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-shot-'));
  const page = path.join(dir, 'p.html');
  fs.writeFileSync(page, html.replace('</head>', '<style>#out{display:none}</style></head>'));
  const r = spawnSync(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${path.join(dir, 'profile')}`,
    `--window-size=${w},${h}`, '--virtual-time-budget=4000', `--screenshot=${file}`, 'file:///' + page.replace(/\\/g, '/')], { encoding: 'utf8', timeout: 60000 });
  console.log(path.basename(file), fs.existsSync(file) ? 'ok' : 'FAILED ' + (r.stderr || '').slice(0, 200));
}

// 1. The rail: search with highlight, time on each prompt, one selected prompt, details open.
const now = new Date(), at = (d, m) => new Date(now.getTime() - d * 864e5 - m * 6e4).toISOString();
const U = (t, text) => JSON.stringify({ type: 'user', timestamp: t, message: { role: 'user', content: text } });
const A = (t, c) => JSON.stringify({ type: 'assistant', timestamp: t, message: { role: 'assistant', content: c, stop_reason: c.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' } });
const R = (t, id, type) => JSON.stringify({ type: 'user', timestamp: t, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, toolUseResult: { type } });
const txt = s => ({ type: 'text', text: s });
const WS = 'C:\\Work\\shop-app';
const lines = [
  U(at(4, 30), 'The checkout page is slow. Can you find out why?'),
  A(at(4, 29), [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: WS + '\\src\\checkout.js' } }]), R(at(4, 28), 'r1', 'text'),
  A(at(4, 27), [txt('The slow part is the price lookup: it runs once per item. I can cache it.')]),
  U(at(0, 50), 'Yes, cache the price lookup and add a test.'),
  A(at(0, 49), [{ type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: WS + '\\src\\checkout.js' } }]), R(at(0, 47), 'e1', 'update'),
  A(at(0, 46), [{ type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: WS + '\\tests\\price-cache.test.js' } }]), R(at(0, 45), 'w1', 'create'),
  A(at(0, 44), [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test' } }]), R(at(0, 42), 'b1', 'text'),
  A(at(0, 41), [txt('Done: the price lookup is cached and the new test passes. Should I also cache the shipping lookup?')]),
  U(at(0, 5), 'Not now. Thanks.'),
  A(at(0, 4), [txt('Understood. The price lookup is the only change.')]),
];
const parsed = rail.parseLines(lines);
const prompts = details.present(parsed.prompts, { folders: [WS], now: now.getTime(), mtimes: {} });
prompts.forEach(p => { p.tid = 'turn-' + p.index; });
const msg = { type: 'data', sessions: [], file: 'demo.jsonl', pinned: false, sel: 1, data: { files: ['demo.jsonl'], title: 'Speed up checkout', prompts, open: [] }, match: { kind: 'following', text: 'Following: Speed up checkout' }, error: null };
const after = `(async function(){ const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return new Promise(r => setTimeout(r, 60)); };
  await post(${JSON.stringify(msg)});
  const f = document.getElementById('filter'); f.value = 'price'; f.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 120));
  const b = [...document.querySelectorAll('.detbtn')].find(x => x.closest('.turn').dataset.i === '1'); if (b) b.click();
  await post({ type: 'select', index: 1 });
  window.scrollTo(0, 0);
})();`;
shot(railPage({ after }), path.join(root, 'images', 'rail-search-details.png'), 520, 900);

// 1b. The ribbon: prompts, one-line replies, a pinned Waiting on you bar (open question from the transcript). Neutral avatar.
{
  const lines2 = [
    U(at(0, 90), 'Check why the nightly export is slow.'),
    A(at(0, 89), [txt('The export spends most of its time waiting on the disk. I moved the temp folder to the faster drive and it now finishes in 4 minutes instead of 19.')]),
    U(at(0, 40), 'Great. Publish it, and tell me if anything looks odd.'),
    A(at(0, 39), [txt('Published. Three warnings came up about empty rows; they look harmless. Do you want me to keep the empty rows or drop them in future runs?')]),
  ];
  const p2 = rail.parseLines(lines2);
  const prompts2 = details.present(p2.prompts, { folders: [WS], now: now.getTime(), mtimes: {} });
  prompts2.forEach(p => { p.tid = 'turn-' + p.index; });
  const msg2 = { type: 'data', sessions: [], file: 'demo.jsonl', pinned: false, data: { files: ['demo.jsonl'], title: 'Nightly export check', prompts: prompts2, open: p2.open }, match: { kind: 'following', text: 'Following: Nightly export check' }, error: null };
  const after2 = `(async function(){ window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg2)} })); await new Promise(r => setTimeout(r, 150)); window.scrollTo(0, 0); })();`;
  shot(railPage({ after: after2 }), path.join(root, 'images', 'ribbon.png'), 520, 640);
}

// 2. Chats waiting on you
const theme = read(path.join(root, 'tests/fixtures/theme.css'));
const stub = '<script>window.acquireVsCodeApi=()=>({getState:()=>({}),setState(){},postMessage(){}});</script>';
const rows = [
  { id: 'a1', kind: 'prose', project: 'shop-app', question: 'Should I also cache the shipping lookup?', waited: '12 min' },
  { id: 'a2', kind: 'ask', project: 'docs-site', question: 'Which of the three layouts do you want for the landing page?', waited: '2 h' },
  { id: 'a3', kind: 'prose', project: 'invoice-tool', question: 'The export has 3 warnings. Ship it anyway?', waited: '1 d' },
];
shot(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${theme}\n${read(path.join(root, 'media/waiting.css'))}</style></head><body><div id="root"></div>${stub}<script>${read(path.join(root, 'media/waiting.js'))}</script><script>window.dispatchEvent(new MessageEvent('message',{data:{type:'data',rows:${JSON.stringify(rows)}}}))</script><pre id="out"></pre></body></html>`,
  path.join(root, 'images', 'chats-waiting.png'), 520, 330);

// 3. Open decisions with the delivery line
const dq = { id: 'n1', state: 'open', question: 'Delete the staging copy of the report?', asker: 'cleanup-job', asked_at: '2026-03-02T09:05:00Z', options: [{ key: 'del', label: 'Delete', recommended: true }, { key: 'keep', label: 'Keep' }], blocks: 'the weekly clean-up' };
const dl = (late, read) => ({ savedAt: '2026-03-02T09:20:11.000Z', read, readBy: read ? 'export-job' : null, readAt: read ? '2026-03-02T09:20:40.000Z' : null, late });
const done = [
  { id: 'd1', state: 'answered', question: 'Ship the nightly export with 3 warnings?', answer: 'Ship it', answered_at: '2026-03-02T09:20:11.000Z', delivery: dl(false, true) },
  { id: 'd2', state: 'answered', question: 'Rotate the log files now?', answer: 'Yes', answered_at: '2026-03-02T09:20:11.000Z', delivery: dl(true, false) },
];
shot(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${theme}\n${read(path.join(root, 'media/decisions.css'))}</style></head><body><div id="root"></div>${stub}<script>${read(path.join(root, 'media/decisions.js'))}</script><script>window.dispatchEvent(new MessageEvent('message',{data:{type:'data',file:'/x/d.jsonl',error:null,open:${JSON.stringify([dq])},done:${JSON.stringify(done)}}}));setTimeout(()=>{document.querySelector('details.done').open=true},50)</script><pre id="out"></pre></body></html>`,
  path.join(root, 'images', 'decisions-delivery.png'), 520, 560);
