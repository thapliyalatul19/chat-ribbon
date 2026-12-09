// Header layout in a real browser at 300, 430 and 600 px wide, on the shipped rail page, with an invented long chat title:
//   - the title stays on one line, does not overflow its box, and ends in an ellipsis when it is too long
//   - the page is never wider than the pane (no sideways scrollbar)
//   - the session picker's text stops before its chevron
// No browser found: prints SKIPPED and exits 0 (a skip is not a pass).
'use strict';
const { findBrowser, runPage } = require('./browser');
const { railPage } = require('./pagebuilder');
const rail = require('../lib/rail');

if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  - ' + i : ''}`); };

const ts = k => new Date(Date.UTC(2026, 2, 2, 9, 0, k)).toISOString();
const U = (t, k) => JSON.stringify({ type: 'user', uuid: 'u' + k, timestamp: ts(k), message: { role: 'user', content: t } });
const A = (t, k) => JSON.stringify({ type: 'assistant', uuid: 'a' + k, timestamp: ts(k), message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const r = rail.parseLines([U('Question one', 1), A('Answer one.', 2), U('Question two', 3), A('Answer two.', 4)]);
r.prompts.forEach(p => { p.tid = 'turn-' + p.index; });
const TITLE = 'Saved chat: Invoice tool: walk-through chat with a deliberately long name';
const msg = { type: 'data', sessions: [], file: 'demo.jsonl', pinned: false, match: { kind: 'saved', text: TITLE }, data: { files: ['demo.jsonl', 'b.jsonl'], title: TITLE, prompts: r.prompts, open: r.open }, ledger: null, error: null };

const STEPS = `(async function () { try {
  const wait = () => new Promise(x => setTimeout(x, 80));
  window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg)} })); await wait(); await wait();
  const doc = document.documentElement, t = document.getElementById('title'), s = document.getElementById('session');
  const res = { w: window.innerWidth };
  res.titleText = t.textContent; res.titleAttr = t.getAttribute('title');
  res.titleOverflows = t.scrollWidth > t.clientWidth + 1;
  res.titleEllipsis = getComputedStyle(t).textOverflow === 'ellipsis' && getComputedStyle(t).overflow !== 'visible' && getComputedStyle(t).whiteSpace === 'nowrap';
  res.titleFits = t.getBoundingClientRect().right <= document.getElementById('rail').getBoundingClientRect().right + 1;
  res.docScroll = doc.scrollWidth; res.docClient = doc.clientWidth;
  res.sideways = doc.scrollWidth > doc.clientWidth;
  const cs = getComputedStyle(s), sr = s.getBoundingClientRect();
  res.textRight = sr.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
  const ch = document.querySelector('.pick-chevron');
  res.chevLeft = ch ? ch.getBoundingClientRect().left : null;
  res.pickEllipsis = cs.textOverflow === 'ellipsis';
  const wide = [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > doc.clientWidth + 1 && !e.closest('select')).map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && e.className.baseVal === undefined ? '.' + String(e.className).split(' ')[0] : ''));
  res.wide = wide.slice(0, 8);
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;

for (const w of [300, 430, 600]) {
  const o = runPage(railPage({ after: STEPS }), w, 800);
  if (o.scriptError) throw new Error(o.scriptError);
  console.log(`      ${w}px: ${JSON.stringify(o)}`);
  ok(`${w}px: title does not overflow its box and ends in an ellipsis`, o.titleEllipsis && o.titleFits, `box inside pane ${o.titleFits}`);
  ok(`${w}px: the title box stays inside the pane`, o.titleFits);
  ok(`${w}px: hovering the title shows the full title`, o.titleAttr === TITLE && o.titleText === TITLE, `title attribute ${o.titleAttr}`);
  ok(`${w}px: the view is not wider than the pane`, !o.sideways, `scroll ${o.docScroll} client ${o.docClient} wide ${o.wide}`);
  ok(`${w}px: picker text stops left of the chevron and ends in an ellipsis`, o.chevLeft !== null && o.textRight <= o.chevLeft && o.pickEllipsis, `text right ${o.textRight} chevron left ${o.chevLeft}`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
