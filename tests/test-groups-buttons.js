// Source headings and Drop / Keep buttons, in the Open decisions view and in the pinned "Waiting on you" bar.
// Runs the shipped pages in a headless browser. No browser found: prints SKIPPED, exits 0 (a skip is not a pass).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const { root, railPage } = require('./pagebuilder');
const synthetic = require('./synthetic');
const fake = require('./fake-vscode');

if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const read = f => fs.readFileSync(f, 'utf8');
const inScript = s => s.replace(/<\/script/gi, '<\\/script');

const row = (id, q, extra) => ({ id, state: 'open', question: q, asker: 'Test', asked_at: '2026-03-02T11:00:00Z', options: [], blocks: '', ...extra });
const FILE = row('f-1', 'File question one?', {});
const ADD = row('\u0000mail\u0000r 7', 'Add-on question?', { source: 'mail', asker: 'Mail · Alice', canDrop: true, canKeep: true });
const ADD_DROP = row('\u0000mail\u0000r 8', 'Drop-only question?', { source: 'mail', asker: 'Mail', canDrop: true, canKeep: false });
const ID_ODD = '\u0000mail\u0000r 7';

// ---- Open decisions view ----
const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return new Promise(r => setTimeout(r, 40)); };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const res = {};
  const base = { type: 'data', file: '/x/d.jsonl', error: null, done: [] };
  await post({ ...base, open: ROWS_ONE });
  res.oneGroup = $$('.group').length; res.oneBtns = $$('.dk button').length; res.oneAsker = $('.asker').textContent;
  await post({ ...base, open: ROWS_TWO });
  res.twoGroup = $$('.group').map(g => g.textContent);          // first card: the file row
  res.fileBtns = $$('.dk button').length;
  $$('.nav .btn')[1].click(); await post({ type: 'noop' });
  res.twoGroup2 = $$('.group').map(g => g.textContent);          // second card: the add-on row
  res.asker2 = $('.asker').textContent;
  res.btns2 = $$('.dk button').map(b => b.textContent);
  $$('.dk button')[0].click(); $$('.dk button')[1].click();
  res.posted = window.__posted.filter(m => m.type === 'drop' || m.type === 'keep');
  $$('.nav .btn')[1].click(); await post({ type: 'noop' });
  res.btns3 = $$('.dk button').map(b => b.textContent);          // drop-only row
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;
function dpage(jsFile) {
  const steps = STEPS.replace('ROWS_ONE', JSON.stringify([FILE, { ...FILE, id: 'f-2' }])).replace('ROWS_TWO', JSON.stringify([FILE, ADD, ADD_DROP]));
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${read(path.join(root, 'tests/fixtures/theme.css'))}\n${read(path.join(root, 'media/decisions.css'))}</style></head><body><div id="root"></div>
<script>window.__posted=[];window.acquireVsCodeApi=()=>({postMessage(m){window.__posted.push(m)}});</script>
<script>${read(jsFile)}</script><script>${steps}</script><pre id="out"></pre></body></html>`;
}
for (const w of [300, 420]) {
  const t = w + 'px view';
  const r = runPage(dpage(path.join(root, 'media/decisions.js')), w, 700);
  if (r.scriptError) { ok(t + ': page ran', false, r.scriptError); continue; }
  ok(`${t}: one source: no heading, asker as before`, r.oneGroup === 0 && r.oneAsker === 'Test');
  ok(`${t}: file rows never show Drop or Keep`, r.oneBtns === 0 && r.fileBtns === 0);
  ok(`${t}: two sources: heading "Decision file" over the file row`, r.twoGroup.length === 1 && r.twoGroup[0] === 'Decision file', JSON.stringify(r.twoGroup));
  ok(`${t}: two sources: heading "Mail" over the add-on row, asker without the label`, r.twoGroup2[0] === 'Mail' && r.asker2 === 'Alice', JSON.stringify([r.twoGroup2, r.asker2]));
  ok(`${t}: Drop and Keep shown on a row whose source has both`, r.btns2.join() === 'Drop,Keep', r.btns2.join());
  ok(`${t}: a click posts {type, id} with the id string unchanged`, r.posted.length === 2 && r.posted[0].type === 'drop' && r.posted[1].type === 'keep' && r.posted.every(m => m.id === ID_ODD && Object.keys(m).length === 2), JSON.stringify(r.posted));
  ok(`${t}: only the supported button is shown (drop-only row)`, r.btns3.join() === 'Drop', r.btns3.join());
}

// ---- Waiting on you bar ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-gb-'));
const workspace = path.join(tmp, 'ws'); fs.mkdirSync(workspace);
const data = synthetic.build({ root: path.join(tmp, 'projects'), workspace });
const h = fake.start({ workspace, settings: { 'chatRibbon.projectsDir': data.root, 'chatRibbon.decisionFile': data.decisionFile } });
const msg = h.open('chatRibbon.promptRail').last('data');
h.dispose();
const brow = (id, q, extra) => ({ id, question: q, blocks: '', asker: 'Test', ageText: '5 min', options: [], ...extra });
const BAR = [brow('f-1', 'File bar question?'), brow(ID_ODD, 'Add-on bar question?', { source: 'mail', asker: 'Mail · Alice', canDrop: true, canKeep: true }), brow('\u0000mail\u0000r 8', 'Drop-only bar?', { source: 'mail', asker: 'Mail', canDrop: true })];
const barDrive = rows => `
setTimeout(async () => {
  const o = {};
  try {
    const send = m => window.dispatchEvent(new MessageEvent('message', { data: m }));
    send(${inScript(JSON.stringify({ ...msg, ledger: { ...(msg.ledger || {}), waiting: 'ROWS' } })).replace('"ROWS"', () => inScript(JSON.stringify(rows)))});
    await new Promise(r => setTimeout(r, 150));
    const L = document.getElementById('ledger');
    o.heads = [...L.querySelectorAll('.lgroup')].map(e => e.textContent);
    o.btns = [...L.querySelectorAll('.lrow')].map(r => [...r.querySelectorAll('.dk')].map(b => b.textContent).join());
    [...L.querySelectorAll('.dk')].forEach(b => b.click());
    o.posted = window.__posted.filter(m => m.type === 'dropDecision' || m.type === 'keepDecision');
  } catch (e) { o.error = String(e && e.stack || e); }
  document.getElementById('out').textContent = JSON.stringify(o);
}, 50);`;
for (const w of [390, 1280]) {
  const t = w + 'px bar';
  const one = runPage(railPage({ after: barDrive([BAR[0], brow('f-2', 'Second file question?')]) }), w, 700);
  const two = runPage(railPage({ after: barDrive(BAR) }), w, 700);
  if (one.error || two.error) { ok(t + ': page ran', false, one.error || two.error); continue; }
  ok(`${t}: one source: no heading, no buttons`, one.heads.length === 0 && one.btns.every(b => b === ''), JSON.stringify(one));
  ok(`${t}: two sources: one heading per source, in row order`, two.heads.join() === 'Decision file,Mail', two.heads.join());
  ok(`${t}: buttons only on rows with the flag`, two.btns.join('|') === '|Drop,Keep|Drop', two.btns.join('|'));
  ok(`${t}: clicks post dropDecision / keepDecision with the id unchanged`, two.posted.length === 3 && two.posted.map(m => m.type).join() === 'dropDecision,keepDecision,dropDecision' && two.posted[0].id === ID_ODD, JSON.stringify(two.posted));
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* held */ }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
