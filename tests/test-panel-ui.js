// Features 1, 2 and 4 as the user sees them, in a real browser (headless Chrome or Edge) at 390 and 1280 px, on the shipped
// media/*.js and rail.css: selected prompt, search box (hits, "n of N", Enter / Shift+Enter / Escape, highlight), time on
// every prompt (today = time, older = date + time, tooltip = full), collapsed details (click and arrow keys).
// RED arms (390 px): no search module; a details module whose click does nothing; a search module that forgets to remove old
// marks. No browser found: prints SKIPPED, exits 0 (a skip is not a pass).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const { railPage, root } = require('./pagebuilder');
const rail = require('../lib/rail');
const details = require('../lib/details');

if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const now = new Date();
const at = (daysAgo, mins) => new Date(now.getTime() - daysAgo * 86400000 - mins * 60000).toISOString();
const U = (t, text) => JSON.stringify({ type: 'user', timestamp: t, message: { role: 'user', content: text } });
const A = (t, content) => JSON.stringify({ type: 'assistant', timestamp: t, message: { role: 'assistant', content, stop_reason: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' } });
const R = (t, id, type) => JSON.stringify({ type: 'user', timestamp: t, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, toolUseResult: { type } });
const txt = s => ({ type: 'text', text: s });
const WS = 'C:\\Work\\demo-project';
const lines = [
  U(at(400, 0), 'first ever request about the login form'),
  A(at(400, -1), [txt('Looked at the form.')]),
  U(at(3, 10), 'please fix the alpha module'),
  A(at(3, 9), [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: WS + '\\src\\alpha.js' } }, { type: 'tool_use', id: 'r2', name: 'Read', input: { file_path: WS + '\\src\\util.js' } }]),
  R(at(3, 8), 'r1', 'text'), R(at(3, 8), 'r2', 'text'),
  A(at(3, 7), [{ type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: WS + '\\src\\alpha.js' } }]), R(at(3, 6), 'e1', 'update'),
  A(at(3, 5), [txt('Fixed it.')]),
  U(at(0, 20), 'what is left to do'),
  A(at(0, 19), [txt('Only the beta rollout is left.')]),
  U(at(0, 10), 'ship alpha and beta together'),
  A(at(0, 9), [txt('Shipped. Anything else?')]),
  U(at(0, 0), 'thanks'),
  A(at(0, 0), [txt('You are welcome.')]),
];
const parsed = rail.parseLines(lines);
const prompts = details.present(parsed.prompts, { folders: [WS], now: now.getTime(), mtimes: {} });
prompts.forEach(p => { p.tid = 'turn-' + p.index; });
const msg = { type: 'data', sessions: [], file: 'demo.jsonl', pinned: false, data: { files: ['demo.jsonl'], title: 'Demo chat', prompts, open: parsed.open }, error: null };

const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return new Promise(r => setTimeout(r, 60)); };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const key = (el, k, shift) => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: !!shift, bubbles: true, cancelable: true })); return new Promise(r => setTimeout(r, 60)); };
  const typeQ = async v => { const f = $('#filter'); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 80)); };
  const res = {};
  await post(${JSON.stringify(msg)});
  res.turns = $$('#rail .turn').length;
  // ---- time ----
  const whens = $$('#rail .stamp .when');
  res.whenCount = whens.length;
  res.whenTexts = whens.map(w => w.textContent);
  res.whenTitles = whens.map(w => w.title);
  // ---- details: collapsed by default ----
  res.detBtns = $$('.detbtn').length;
  res.detAllHidden = $$('.detbody').every(b => b.hidden);
  const d2 = $$('#rail .turn')[1];
  d2.querySelector('.detbtn').click(); await new Promise(r => setTimeout(r, 40));
  res.detOpenAfterClick = !d2.querySelector('.detbody').hidden;
  res.detText = d2.querySelector('.detbody').textContent;
  res.detExpandedAttr = d2.querySelector('.detbtn').getAttribute('aria-expanded');
  const bodyRect = d2.querySelector('.detbody').getBoundingClientRect();
  res.detInside = bodyRect.right <= window.innerWidth + 1 && bodyRect.left >= -1;
  d2.querySelector('.detbtn').click(); await new Promise(r => setTimeout(r, 40));
  res.detClosedAfterSecondClick = d2.querySelector('.detbody').hidden;
  // ---- selection and arrow keys ----
  await post({ type: 'select', index: 1 });
  res.selCount = $$('#rail .turn.sel').length; res.selIndex = ($('#rail .turn.sel') || { dataset: {} }).dataset.i;
  await key(document.body, 'ArrowRight');
  res.rightOpens = !d2.querySelector('.detbody').hidden;
  await post(${JSON.stringify(msg)});
  res.openKeptAcrossRedraw = !$$('#rail .turn')[1].querySelector('.detbody').hidden;
  await key(document.body, 'ArrowLeft');
  res.leftCloses = $$('#rail .turn')[1].querySelector('.detbody').hidden;
  window.__posted.length = 0;
  $$('#rail .turn')[3].querySelector('.bubble').click();
  res.clickSelects = ($('#rail .turn.sel') || { dataset: {} }).dataset.i;
  res.clickPosted = window.__posted.filter(m => m.type === 'navSelect').map(m => m.index);
  // ---- search ----
  await typeQ('alpha');
  res.alphaTurns = $$('#rail .turn').length;
  res.alphaMarks = $$('#rail mark.hit').map(m => m.textContent.toLowerCase());
  res.alphaCounter = $('#hits').textContent;
  await key($('#filter'), 'Enter'); res.afterEnter = $('#hits').textContent;
  await key($('#filter'), 'Enter'); res.afterEnter2 = $('#hits').textContent;
  await key($('#filter'), 'Enter', true); res.afterShiftEnter = $('#hits').textContent;
  await typeQ('beta');
  res.betaTurns = $$('#rail .turn').length;
  res.betaMarkTexts = [...new Set($$('#rail mark.hit').map(m => m.textContent.toLowerCase()))];
  res.betaCounter = $('#hits').textContent;
  await typeQ('alpha beta');
  res.bothTurns = $$('#rail .turn').length;
  await typeQ('zzzz');
  res.noneCounter = $('#hits').textContent; res.noneMsg = ($('#rail .empty') || {}).textContent || '';
  await typeQ('alpha');
  await key($('#filter'), 'Escape');
  res.escValue = $('#filter').value; res.escTurns = $$('#rail .turn').length; res.escMarks = $$('#rail mark.hit').length; res.escCounter = $('#hits').textContent;
  // ---- layout ----
  res.noSideScroll = document.documentElement.scrollWidth <= window.innerWidth + 1;
  await typeQ('alpha');
  const h = $('header').getBoundingClientRect(), hits = $('#hits').getBoundingClientRect(), f = $('#filter').getBoundingClientRect();
  res.hitsInHeader = hits.right <= window.innerWidth + 1 && hits.left >= f.left && hits.bottom <= h.bottom + 1;
  res.width = window.innerWidth;
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nAlpha = prompts.filter(p => /alpha/i.test(p.text + ' ' + p.reply)).length;   // 2 (prompt 2 and 4)
const nBeta = prompts.filter(p => /beta/i.test(p.text + ' ' + p.reply)).length;     // 2 (prompt 3 reply, prompt 4)
const nBoth = prompts.filter(p => /alpha/i.test(p.text + ' ' + p.reply) && /beta/i.test(p.text + ' ' + p.reply)).length;

function checks(r, w, who) {
  const t = n => `${w}px: ${n}`;
  if (r.scriptError) { ok(t('page script ran'), false, r.scriptError.slice(0, 300)); return; }
  ok(t('one card per prompt'), r.turns === prompts.length, String(r.turns));
  // time
  ok(t('every prompt shows when it was sent'), r.whenCount === prompts.length);
  ok(t('a prompt sent today shows the time only'), /^\d{1,2}:\d{2}/.test(r.whenTexts[4]) && !/[A-Za-z]{3} \d/.test(r.whenTexts[4]), r.whenTexts[4]);
  ok(t('an older prompt shows date and time'), /[A-Za-z]{3}/.test(r.whenTexts[1]) && /\d{1,2}:\d{2}/.test(r.whenTexts[1]), r.whenTexts[1]);
  ok(t('a prompt from last year shows the year too'), /\d{4}/.test(r.whenTexts[0]), r.whenTexts[0]);
  ok(t('the tooltip has the full local date and time'), r.whenTitles.every(x => /\d{4}/.test(x) && /\d{1,2}:\d{2}:\d{2}/.test(x)), r.whenTitles[1]);
  // details
  ok(t('every prompt has a Details button and all are collapsed at first'), r.detBtns === prompts.length && r.detAllHidden === true);
  ok(t('one click opens the details'), r.detOpenAfterClick === true && r.detExpandedAttr === 'true');
  ok(t('details say how long, how it ended, the tools with counts and the files'), /Took\s*5 min/.test(r.detText) && /Ended\s*answered/.test(r.detText) && /Edit ×1, Read ×2|Read ×2, Edit ×1/.test(r.detText) && /edited\s*src\/alpha\.js/.test(r.detText), r.detText);
  ok(t('the details block stays inside the panel width'), r.detInside === true);
  ok(t('a second click closes them'), r.detClosedAfterSecondClick === true);
  ok(t('the host can select a prompt: exactly one card is marked'), r.selCount === 1 && r.selIndex === '1', r.selCount + '/' + r.selIndex);
  ok(t('Right arrow opens the selected prompt\'s details, Left closes them'), r.rightOpens === true && r.leftCloses === true);
  ok(t('an opened details block stays open when the page is redrawn'), r.openKeptAcrossRedraw === true);
  ok(t('clicking a card selects it and tells the host'), r.clickSelects === '3' && eq(r.clickPosted, [3]), r.clickSelects + ' ' + JSON.stringify(r.clickPosted));
  // search
  ok(t('search keeps the prompts whose prompt or reply has the word'), r.alphaTurns === nAlpha, r.alphaTurns + ' vs ' + nAlpha);
  ok(t('search highlights each hit'), r.alphaMarks.length >= nAlpha && r.alphaMarks.every(x => x === 'alpha'), JSON.stringify(r.alphaMarks));
  ok(t('search shows "1 of N"'), r.alphaCounter === `1 of ${nAlpha}`, r.alphaCounter);
  ok(t('Enter steps to the next hit, Shift+Enter back'), r.afterEnter === `2 of ${nAlpha}` && r.afterEnter2 === `1 of ${nAlpha}` && r.afterShiftEnter === `${nAlpha} of ${nAlpha}`, [r.afterEnter, r.afterEnter2, r.afterShiftEnter].join(' | '));
  ok(t('a word that is only in a reply finds that prompt'), r.betaTurns === nBeta && r.betaCounter === `1 of ${nBeta}`, r.betaTurns + ' ' + r.betaCounter);
  ok(t('changing the query leaves no highlight of the old query'), eq(r.betaMarkTexts, ['beta']), JSON.stringify(r.betaMarkTexts));
  ok(t('two words must both be present'), r.bothTurns === nBoth, String(r.bothTurns));
  ok(t('no hit says "0 of 0"'), r.noneCounter === '0 of 0' && /Nothing matches/.test(r.noneMsg), r.noneCounter + ' ' + r.noneMsg);
  ok(t('Escape clears the box, the highlight and the count, and brings every prompt back'), r.escValue === '' && r.escTurns === prompts.length && r.escMarks === 0 && r.escCounter === '', JSON.stringify([r.escValue, r.escTurns, r.escMarks, r.escCounter]));
  ok(t('no sideways scroll'), r.noSideScroll === true);
  ok(t('the "n of N" count sits inside the header'), r.hitsInHeader === true);
}

for (const w of [390, 1280]) checks(runPage(railPage({ after: STEPS }), w, 800), w);

// ---- RED arms (390 px) ----
const read = f => fs.readFileSync(path.join(root, 'media', f), 'utf8').split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
const mut = (file, find, repl) => { const s = read(file); ok(`mutant target present in ${file}`, s.includes(find)); const f = path.join(dir, file); fs.writeFileSync(f, s.replace(find, repl)); return f; };

const noSearch = runPage(railPage({ after: STEPS, skip: ['search.js'] }), 390, 800);
ok('RED arm: without the search module there is no "1 of N" and no highlight', !!noSearch.scriptError || (noSearch.alphaCounter !== `1 of ${nAlpha}` && noSearch.alphaMarks.length === 0), noSearch.scriptError ? 'the page script failed without the module' : JSON.stringify([noSearch.alphaCounter, noSearch.alphaMarks]));

const deadDet = mut('details.js', "const det = b.closest('.det'); set(det, det.querySelector('.detbody').hidden); return true;", 'return true;');
const rDet = runPage(railPage({ after: STEPS, mods: { 'details.js': deadDet } }), 390, 800);
ok('RED arm: a details block whose click does nothing fails the one-click check', !rDet.scriptError && rDet.detOpenAfterClick === false);

const stale = mut('search.js', 'unmark(rail);\n        const c0', 'const c0');
const rStale = runPage(railPage({ after: STEPS, mods: { 'search.js': stale } }), 390, 800);
ok('RED arm: a search that forgets to remove old marks leaves highlights on the page after Escape (the clear check fails)', !rStale.scriptError && (rStale.escMarks > 0 || !eq(rStale.betaMarkTexts, ['beta'])), 'marks after Escape: ' + rStale.escMarks);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
