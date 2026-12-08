// The selected prompt (keys, "Go to") and the current search hit must sit just below the sticky header and the pinned
// "Waiting on you" bar: not under them. Runs the shipped page in a headless browser. Needs Chrome or Edge.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const synthetic = require('./synthetic');
const fake = require('./fake-vscode');
const { railPage } = require('./pagebuilder');
const { findBrowser, runPage } = require('./browser');

if (!findBrowser()) { console.log('pinned bar: SKIPPED, no Chrome or Edge found'); process.exit(0); }

let passed = 0; const failed = [];
function t(name, cond, got) {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed.push(name); console.log('FAIL ' + name + (got !== undefined ? '\n       got ' + JSON.stringify(got) : '')); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-bar-'));
const workspace = path.join(tmp, 'ws'); fs.mkdirSync(workspace);
const data = synthetic.build({ root: path.join(tmp, 'projects'), workspace });
const h = fake.start({ workspace, settings: { 'chatRibbon.projectsDir': data.root, 'chatRibbon.decisionFile': data.decisionFile } });
const msg = h.open('chatRibbon.promptRail').last('data');
h.dispose();
const inScript = s => s.replace(/<\/script/gi, '<\\/script');

const drive = `
const M = ${inScript(JSON.stringify(msg))};
const send = m => window.dispatchEvent(new MessageEvent('message', { data: m }));
const wait = ms => new Promise(r => setTimeout(r, ms));
const box = s => document.querySelector(s).getBoundingClientRect();
// bottom edge of whatever stays on top of the page right now: the header, and the bar when it overlaps the view below it
const cover = () => { let c = box('header').bottom; const l = document.getElementById('ledger');
  if (l.classList.contains('has')) { const r = l.getBoundingClientRect(); if (r.bottom > c && r.top < c + 12) c = r.bottom; } return c; };
const at = el => { const top = el.getBoundingClientRect().top, c = cover(); return { top: Math.round(top), cover: Math.round(c), gap: Math.round(top - c), view: innerHeight }; };
setTimeout(async () => {
  const o = {};
  try {
    send(M); await wait(150);
    o.rows = document.querySelectorAll('#ledger .lrow').length;
    send({ type: 'select', index: 20 }); await wait(150);
    o.select = at(document.querySelector('#rail .turn[data-i="20"]'));
    send({ type: 'select', index: 21 }); await wait(150);
    o.next = at(document.querySelector('#rail .turn[data-i="21"]'));
    send({ type: 'select', index: 20 }); await wait(150);
    o.prev = at(document.querySelector('#rail .turn[data-i="20"]'));
    send({ type: 'select', index: 0 }); await wait(150);
    o.first = at(document.querySelector('#rail .turn[data-i="0"]'));
    const f = document.getElementById('filter');
    f.value = 'change'; f.dispatchEvent(new Event('input', { bubbles: true })); await wait(150);
    for (let i = 0; i < 6; i++) { f.dispatchEvent(new KeyboardEvent('keydown', { ['key']: 'Enter', bubbles: true, cancelable: true })); await wait(40); }
    await wait(100);
    o.search = at(document.querySelector('#rail .turn.hitcur'));
  } catch (e) { o.error = String(e && e.stack || e); }
  document.getElementById('out').textContent = JSON.stringify(o);
}, 50);`;

for (const [width, height] of [[390, 900], [1280, 900], [390, 500], [1280, 500], [390, 300]]) {
  for (const open of [0, 3]) {
    const m = open ? msg : { ...msg, ledger: { ...(msg.ledger || {}), waiting: [] } };
    const r = runPage(railPage({ after: drive.replace(inScript(JSON.stringify(msg)), () => inScript(JSON.stringify(m))) }), width, height);
    const where = `${width}x${height}, ${open} open decisions`;
    if (r.error) { t(where + ': page ran', false, r.error); continue; }
    t(`${where}: the bar draws ${open} rows`, r.rows === open, r.rows);
    for (const k of ['select', 'next', 'prev', 'first', 'search']) {
      const g = r[k];
      // not hidden (gap >= 0) and inside the view; except for the first turn it also sits close below (<= 40 px)
      t(`${where}: ${k}: the turn's top is visible just below the header and bar`, g && g.gap >= 0 && g.top < g.view - 20 && (k === 'first' || g.gap <= 40), g);
    }
  }
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* held */ }
console.log(`\npinned bar: ${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
