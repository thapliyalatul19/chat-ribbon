// Rail layout and scroll behaviour, run in a real browser (headless Chrome or Edge) on the shipped media/rail.js and rail.css
// with an INVENTED transcript. Checks at 390 px and 1280 px wide:
//   - one scroll: no box inside the rail scrolls by itself, the page does; no sideways overflow
//   - a long reply is shown whole; only a reply over about 3 screens is folded (and the fold clips, it does not scroll)
//   - a refresh with nothing new leaves the page nodes alone (no redraw)
//   - a new turn is added without touching the earlier ones, and a reader who scrolled up keeps their place ("1 new" on the button)
//   - a reader at the bottom keeps following the newest turn
//   - the "Waiting on you" bar draws the decision file's open records and an option click posts an answer
// RED arms run the same page on the 0.1.0 rail (tests/fixtures/old-0.1.0) and must fail at least the redraw and place checks.
// No browser found: prints SKIPPED and exits 0 (a skip is not a pass; the report must say so).
'use strict';
const path = require('path');
const { findBrowser, runPage } = require('./browser');
const { railPage, root } = require('./pagebuilder');
const rail = require('../lib/rail');

if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }

let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

// ---- an invented transcript: short turns, one 60-line reply, one 600-line reply ----
const ts = k => new Date(Date.UTC(2026, 2, 2, 9, 0, k)).toISOString();
const U = (t, k) => JSON.stringify({ type: 'user', uuid: 'u' + k, timestamp: ts(k), message: { role: 'user', content: t } });
const A = (t, k) => JSON.stringify({ type: 'assistant', uuid: 'a' + k, timestamp: ts(k), message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const para = (n, tag) => Array.from({ length: n }, (_, i) => `${tag} line ${i + 1}: the quick brown fox jumps over the lazy dog and keeps going.`).join('\n\n');
function lines(turns, extra) {
  const out = [];
  for (let i = 0; i < turns; i++) {
    out.push(U(`Question number ${i + 1}`, i * 2 + 1));
    out.push(A(i === 3 ? para(30, 'MEDIUM') : i === 5 ? para(300, 'LONG') : `Short answer ${i + 1}.`, i * 2 + 2));
  }
  return out.concat(extra || []);
}
function message(turns, ledger) {
  const r = rail.parseLines(lines(turns));
  r.prompts.forEach(p => { p.tid = 'turn-' + p.index; });
  return { type: 'data', sessions: [], file: 'demo.jsonl', pinned: false, data: { files: ['demo.jsonl'], title: 'Demo session', prompts: r.prompts, open: r.open }, ledger: ledger || null, error: null };
}

const BAR = { waiting: [
  { id: 'demo-1', question: 'Publish the nightly export anyway?', blocks: 'Monday report', asker: 'Export job', ageText: '3 h', options: [{ key: 'publish', label: 'Publish with a note', recommended: true }, { key: 'hold', label: 'Hold it' }] },
  { id: 'demo-2', question: 'Which colour for the badge?', blocks: '', asker: '', ageText: '1 d', options: [] }], unrecorded: [] };

// The script that runs inside the page: it plays the steps and writes the measurements to #out.
const STEPS = `
(async function () { try {
  const D1 = ${'__D1__'}, D2 = ${'__D2__'}, D3 = ${'__D3__'}, BAR = ${'__BAR__'};
  const frame = () => new Promise(r => setTimeout(r, 50));   // timers only: animation frames do not tick in headless virtual time
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return frame(); };
  const doc = document.documentElement, rail = document.getElementById('rail');
  const res = {};
  await post(D1); await frame();
  // one scroll: any element in the rail that clips and scrolls its own content
  const inner = [...rail.querySelectorAll('*')].filter(e => { const o = getComputedStyle(e).overflowY; return (o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 1; });
  res.innerScrollBoxes = inner.length;
  res.pageScrolls = doc.scrollHeight > window.innerHeight + 5;
  res.sideways = doc.scrollWidth > window.innerWidth + 1;
  res.vh = window.innerHeight;
  const bub = [...rail.querySelectorAll('.bubble.me-b')];
  const med = bub.find(b => b.textContent.includes('MEDIUM line 30')), lng = bub.find(b => b.textContent.includes('LONG line 300') || b.textContent.includes('LONG line 1:'));
  res.mediumWhole = !!med && med.scrollHeight <= med.clientHeight + 2 && !med.classList.contains('folded');
  res.mediumHeight = med ? med.clientHeight : 0;
  res.longFoldable = !!lng && lng.classList.contains('foldable') && lng.classList.contains('folded');
  res.longHeight = lng ? lng.clientHeight : 0;
  res.longFullHeight = lng ? lng.scrollHeight : 0;
  res.foldButtons = rail.querySelectorAll('.foldtoggle').length;
  res.shortFolded = bub.filter(b => b.textContent.startsWith('Short answer') && b.classList.contains('folded')).length;
  // fold toggle opens the whole reply
  const tg = rail.querySelector('.foldtoggle'); if (tg) { tg.click(); await frame(); res.openedWhole = lng && !lng.classList.contains('folded'); tg.click(); await frame(); }
  // no redraw: mark nodes, post the same data again
  const nodes = [...rail.children]; nodes.forEach((n, i) => { n.__mark = i + 1; });
  const countBefore = rail.children.length;
  await post(D1);
  res.sameCount = rail.children.length === countBefore;
  res.marksKept = [...rail.children].every((n, i) => n.__mark === i + 1);
  // reader scrolled up: place kept when a turn arrives
  window.scrollTo(0, Math.max(0, Math.floor((doc.scrollHeight - window.innerHeight) / 2))); await frame();
  const y0 = window.scrollY;
  await post(D2);
  res.yBefore = y0; res.yAfter = window.scrollY;
  res.placeKept = Math.abs(window.scrollY - y0) <= 2;
  res.addedOne = rail.children.length === countBefore + 1;
  res.marksKeptAfterAdd = [...rail.children].slice(0, countBefore).every((n, i) => n.__mark === i + 1);
  const nb = document.getElementById('newest');
  res.newestText = nb ? nb.textContent : null; res.newestVisible = !!nb && !nb.hidden;
  // reader at the bottom keeps following
  window.scrollTo(0, doc.scrollHeight); await frame();
  await post(D3);
  res.followsBottom = window.innerHeight + window.scrollY >= doc.scrollHeight - 60;
  // the decisions bar
  await post({ ...D3, ledger: BAR }); await frame();
  const lg = document.getElementById('ledger');
  res.barShown = lg.classList.contains('has') && lg.textContent.includes('Waiting on you') && lg.textContent.includes('Publish the nightly export anyway?') && lg.textContent.includes('3 h');
  res.barButtons = lg.querySelectorAll('button.ans').length;
  res.recStar = lg.querySelector('button.ans.rec') ? lg.querySelector('button.ans.rec').textContent.startsWith('★') : false;
  const first = lg.querySelector('button.ans'); if (first) first.click();
  res.posted = window.__posted.filter(m => m.type === 'answerDecision');
  res.header = document.getElementById('meta').textContent;
  document.getElementById('out').textContent = JSON.stringify(res);
  } catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); }
})();`;

function run(width, height, o) {
  const d1 = message(10), d2 = message(11), d3 = message(12);
  const after = STEPS.replace("'__D1__'", 'x').replace('__D1__', JSON.stringify(d1)).replace('__D2__', JSON.stringify(d2)).replace('__D3__', JSON.stringify(d3)).replace('__BAR__', JSON.stringify(BAR));
  const res = runPage(railPage({ after, ...(o || {}) }), width, height);
  if (res.scriptError) throw new Error(res.scriptError);
  return res;
}

for (const w of [390, 1280]) {
  const r = run(w, 700);
  const t = `${w}px`;
  ok(`${t}: no box inside the rail scrolls by itself`, r.innerScrollBoxes === 0, `${r.innerScrollBoxes} boxes`);
  ok(`${t}: the page is the scroll, and nothing overflows sideways`, r.pageScrolls && !r.sideways);
  ok(`${t}: a 30-paragraph reply is shown whole (not clipped, not folded)`, r.mediumWhole, `height ${r.mediumHeight}`);
  ok(`${t}: a reply over about 3 screens is folded to 2 screens and has a Show more button`, r.longFoldable && r.foldButtons === 1 && r.longFullHeight > r.vh * 3 && r.longHeight <= r.vh * 2 + 4, `shown ${r.longHeight} of ${r.longFullHeight}, screen ${r.vh}`);
  ok(`${t}: short replies are never folded`, r.shortFolded === 0);
  ok(`${t}: Show more opens the whole reply`, r.openedWhole === true);
  ok(`${t}: a refresh with nothing new leaves every node as it was`, r.sameCount && r.marksKept);
  ok(`${t}: a new turn is added once and the earlier nodes are untouched`, r.addedOne && r.marksKeptAfterAdd);
  ok(`${t}: a reader who scrolled up keeps their place`, r.placeKept, `${r.yBefore} -> ${r.yAfter}`);
  ok(`${t}: the Newest button counts what arrived`, r.newestVisible && /1 new/.test(r.newestText || ''), r.newestText);
  ok(`${t}: a reader at the bottom keeps following`, r.followsBottom);
  ok(`${t}: the Waiting on you bar shows the open records with age`, r.barShown && r.header.includes('messages'), r.header);
  ok(`${t}: the bar has one button per option and stars the recommended one`, r.barButtons === 2 && r.recStar);
  ok(`${t}: an option click posts the answer with the decision id and option key`, r.posted.length === 1 && r.posted[0].id === 'demo-1' && r.posted[0].text === 'publish', JSON.stringify(r.posted));
}

// RED arms: the 0.1.0 rail redraws everything and has no place keeping; the checks above must catch that.
{
  const old = run(390, 700, { js: path.join(root, 'tests/fixtures/old-0.1.0/rail.js'), css: path.join(root, 'tests/fixtures/old-0.1.0/rail.css') });
  ok('RED arm (0.1.0 rail): the redraw check goes red', !(old.sameCount && old.marksKept));
  ok('RED arm (0.1.0 rail): the one-scroll or place-kept check goes red', old.innerScrollBoxes > 0 || !old.placeKept || !old.newestVisible);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
