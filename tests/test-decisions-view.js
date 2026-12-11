// Open decisions view in a real browser (headless Chrome or Edge): one card at a time, option buttons, own-answer box,
// the answer posted to the host, paging, the empty state, and text shown as text (never as HTML).
// RED arm: a copy of decisions.js that writes the question with innerHTML must fail the "text is not HTML" check.
// No browser found: prints SKIPPED, exits 0 (a skip is not a pass).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const { root } = require('./pagebuilder');
const D = require('../lib/decisionfile');

if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const read = f => fs.readFileSync(f, 'utf8');

const recs = D.parse(read(path.join(root, 'examples', 'decisions.example.jsonl')));
const evil = { id: 'x', state: 'open', question: 'Is <b id="boom">this</b> bold? <img src=x onerror="document.title=1">', asker: 'Test', asked_at: '2026-03-02T11:00:00Z', options: [], blocks: '' };
const open = D.openList(recs), done = D.doneList(recs);

const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return new Promise(r => setTimeout(r, 40)); };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const res = {};
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: __OPEN__, done: __DONE__ });
  res.ready = window.__posted.some(m => m.type === 'ready');
  res.counter = $('.count').textContent;
  res.question = $('.question').textContent;
  res.asker = $('.asker').textContent;
  res.blocks = ($('.blocks') || {}).textContent || '';
  res.optionLabels = $$('.opt').map(b => b.textContent);
  res.prevDisabled = $('.nav .btn').disabled;
  $$('.nav .btn')[1].click(); await post({ type: 'noop' });
  res.page2 = $('.question').textContent; res.counter2 = $('.count').textContent;
  $$('.nav .btn')[0].click(); await post({ type: 'noop' });
  // option click
  $('.opt.rec').click();
  res.optPost = window.__posted.filter(m => m.type === 'answer');
  res.sendingDisabled = $$('.opt').every(b => b.disabled);
  await post({ type: 'result', id: res.optPost[0].id, saved: true, message: '' });
  res.noteSaved = $('.note') ? $('.note').textContent : '';
  // own answer
  $$('.nav .btn')[1].click(); await post({ type: 'noop' });
  const ta = $('textarea'); ta.value = 'My own words'; ta.dispatchEvent(new Event('input'));
  $('button.primary').click();
  res.ownPost = window.__posted.filter(m => m.type === 'answer').pop();
  await post({ type: 'result', id: res.ownPost.id, saved: false, message: 'Already answered: x' });
  res.noteFail = $('.note').textContent;
  res.draftKept = $('textarea').value;
  // done list
  res.doneSummary = ($('details.done summary') || {}).textContent || '';
  // text is text
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [__EVIL__], done: [] });
  res.boldTags = document.querySelectorAll('.question b, .question img').length; res.title = document.title;
  res.evilShown = $('.question').textContent.includes('<b id="boom">this</b>');
  // the answered card folds 2 s after the host said it was saved; wait that out before the empty states
  await new Promise(r => setTimeout(r, 2100));
  // empty and error states
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [], done: [] }); res.empty = $('.empty').textContent;
  await post({ type: 'data', file: '', error: null, open: [], done: [] }); res.noFile = $('.empty').textContent;
  await post({ type: 'data', file: '/x/d.jsonl', error: 'EACCES', open: [], done: [] }); res.err = $('.err').textContent;
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;

function page(jsFile) {
  const steps = STEPS.replace('__OPEN__', JSON.stringify(open)).replace('__DONE__', JSON.stringify(done)).replace('__EVIL__', JSON.stringify(evil));
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${read(path.join(root, 'tests/fixtures/theme.css'))}\n${read(path.join(root, 'media/decisions.css'))}</style></head><body><div id="root"></div>
<script>window.__posted=[];window.acquireVsCodeApi=()=>({postMessage(m){window.__posted.push(m)}});</script>
<script>${read(jsFile)}</script><script>${steps}</script><pre id="out"></pre></body></html>`;
}
const run = (js, w) => { const r = runPage(page(js), w, 700); if (r.scriptError) throw new Error(r.scriptError); return r; };

for (const w of [300, 420]) {
  const r = run(path.join(root, 'media/decisions.js'), w), t = w + 'px';
  ok(`${t}: the view asks the host for data when it loads`, r.ready);
  ok(`${t}: one decision at a time, "1 of 2", oldest first`, r.counter === '1 of 2' && /nightly export/.test(r.question), r.counter + ' | ' + r.question.slice(0, 40));
  ok(`${t}: the card shows who asks and what it blocks`, r.asker === 'Export job' && r.blocks === 'Blocks: Monday report');
  ok(`${t}: one button per option, the recommended one starred`, r.optionLabels.length === 2 && r.optionLabels[0].startsWith('★ '), r.optionLabels.join(' / '));
  ok(`${t}: Previous is off on the first, Next moves to the second`, r.prevDisabled === true && r.counter2 === '2 of 2' && /colour/.test(r.page2));
  ok(`${t}: an option click posts the decision id and the option key`, r.optPost.length === 1 && r.optPost[0].id === 'demo-1' && r.optPost[0].text === 'publish', JSON.stringify(r.optPost));
  ok(`${t}: buttons are off while the answer is being saved`, r.sendingDisabled);
  ok(`${t}: a saved answer says so; a refused one says NOT recorded and keeps what you typed`, r.noteSaved === 'Recorded.' && /^NOT recorded: Already answered/.test(r.noteFail) && r.draftKept === 'My own words');
  ok(`${t}: your own text is posted as the answer`, r.ownPost && r.ownPost.id === 'demo-2' && r.ownPost.text === 'My own words');
  ok(`${t}: the answered or acted list is collapsed and counted`, r.doneSummary === 'Answered or acted on (1)');
  ok(`${t}: question text is shown as text, never run as HTML`, r.evilShown && r.boldTags === 0 && r.title === '');
  ok(`${t}: empty, no-file and error states say what is wrong`, r.empty === 'Nothing is waiting on you.' && r.noFile === 'No decision file is set.' && /EACCES/.test(r.err));
}

// RED arm: innerHTML instead of textContent for the question.
{
  const src = read(path.join(root, 'media/decisions.js'));
  const target = "c.append(el('div', 'question', d.question));";
  ok('mutant target present (the mutant can differ)', src.includes(target));
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dec-mut-')), 'decisions.js');
  fs.writeFileSync(f, src.replace(target, "{ const q = el('div', 'question'); q.innerHTML = d.question; c.append(q); }"));
  const m = run(f, 420);
  ok('RED arm: a view that writes the question as HTML fails the text-is-text check', !(m.evilShown && m.boldTags === 0));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
