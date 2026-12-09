// Feature 5: "answer delivered" signal and the Open decisions section that opens and collapses by itself.
//  - file format: a "read" line merges onto the answered record and never changes its state
//  - deliveryOf: saved / read / not read yet after the timeout / acted counts as read
//  - reveal (host): a NEW open question brings the view into sight once; the first look and the setting-off case do not
//  - view (real browser, 390 and 1280 px): section opens on a new question, collapses when the last is answered
// RED arms: a view that never collapses ("last answer given, section still expanded"); a reveal that fires on the first look.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const D = require('../lib/decisionfile');
const S = require('../lib/decision-signal');
const { Reveal } = require('../lib/decision-reveal');
const { findBrowser, runPage } = require('./browser');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const read = f => fs.readFileSync(f, 'utf8').split(String.fromCharCode(13, 10)).join('\n');

// ---- file format ----
const recs = D.parse(read(path.join(root, 'examples', 'decisions-delivery.example.jsonl')));
const r1 = recs.find(r => r.id === 'ship-1'), r2 = recs.find(r => r.id === 'ship-2');
ok('a read line adds read_by and read_at and leaves the state "answered"', r1.state === 'answered' && r1.read_by === 'export-job' && r1.read_at === '2026-03-02T09:20:40.000Z', JSON.stringify(r1));
ok('an answered question with no read line has no read fields', r2.state === 'answered' && !r2.read_at && !r2.read_by);
ok('a read line with a bad time or no "by" does not crash and does not change the state', (() => {
  const r = D.parse('{"id":"x","state":"open","question":"q"}\n{"id":"x","state":"read","at":"not a date"}\n{"id":"x","state":"read"}\n')[0];
  return r.state === 'open' && !r.read_at;
})());
const answered = r => r.answered_at ? Date.parse(r.answered_at) : 0;

// ---- delivery ----
const t0 = answered(r2);
let d = S.deliveryOf(r2, t0 + 60e3, 5);
ok('one minute after answering: "Answer saved", not late', d.savedAt === r2.answered_at && d.read === false && d.late === false);
d = S.deliveryOf(r2, t0 + 6 * 60e3, 5);
ok('six minutes after answering, no read line: late ("not read yet")', d.late === true && d.read === false);
ok('the wait is configurable: 10 minutes is not late after 6', S.deliveryOf(r2, t0 + 6 * 60e3, 10).late === false);
ok('a bad timeout falls back to 5 minutes', S.deliveryOf(r2, t0 + 6 * 60e3, 'x').late === true && S.deliveryOf(r2, t0 + 6 * 60e3, 0).late === true);
d = S.deliveryOf(r1, t0 + 3600e3, 5);
ok('with a read line: read by whom and when, never late', d.read === true && d.readBy === 'export-job' && d.readAt === r1.read_at && d.late === false);
ok('an acted record counts as read', S.deliveryOf({ id: 'a', state: 'acted', answered_at: r2.answered_at, acted_at: '2026-03-02T10:00:00Z' }, t0 + 3600e3, 5).late === false);
ok('an open question has no delivery line', S.deliveryOf({ id: 'o', state: 'open' }, t0, 5) === null);
ok('newOpenIds: first look (null) counts nothing as new; later only the new ids', S.newOpenIds(null, [{ id: 'a' }]).length === 0 && S.newOpenIds(new Set(['a']), [{ id: 'a' }, { id: 'b' }]).join() === 'b');

// ---- reveal (host, mocked vscode) ----
function rig(enabled, view) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-')); const f = path.join(tmp, 'd.jsonl'); fs.writeFileSync(f, '');
  const log = { shown: [], cmds: [] };
  const v = view === 'none' ? null : { show: p => log.shown.push(p) };
  const rv = new Reveal({ vscode: { commands: { executeCommand: c => log.cmds.push(c) } }, getFile: () => f, getView: () => v, enabled: () => enabled, log: () => {} });
  return { rv, f, log };
}
const q = (id, extra) => JSON.stringify({ id, state: 'open', question: 'Question ' + id + '?', asked_at: '2026-03-02T09:00:00Z', ...extra }) + '\n';
let g = rig(true); fs.writeFileSync(g.f, q('a')); g.rv.check();
ok('the first look at a file with an open question does not pull the view open', g.log.shown.length === 0);
fs.appendFileSync(g.f, q('b')); g.rv.check();
ok('a new open question reveals the view once, without taking keyboard focus (show(true))', g.log.shown.length === 1 && g.log.shown[0] === true);
g.rv.check(); g.rv.check();
ok('the same questions do not reveal it again', g.log.shown.length === 1);
fs.appendFileSync(g.f, JSON.stringify({ id: 'a', state: 'answered', answer: 'x' }) + '\n' + JSON.stringify({ id: 'b', state: 'answered', answer: 'y' }) + '\n'); g.rv.check();
ok('answering questions does not reveal it', g.log.shown.length === 1);
fs.appendFileSync(g.f, q('c')); g.rv.check();
ok('the next new question reveals it again', g.log.shown.length === 2);
g = rig(false); fs.writeFileSync(g.f, ''); g.rv.check(); fs.appendFileSync(g.f, q('z')); g.rv.check();
ok('with chatRibbon.autoRevealDecisions off nothing is revealed', g.log.shown.length === 0 && g.log.cmds.length === 0);
g = rig(true, 'none'); g.rv.check(); fs.appendFileSync(g.f, q('n')); g.rv.check();
ok('a view that was never opened this session is opened with its focus command', g.log.cmds.join() === 'chatRibbon.decisions.focus');

// RED arm: the first look counts everything as new
const sigSrc = read(path.join(root, 'lib', 'decision-signal.js'));
const tgt = 'if (prevIds === null || prevIds === undefined) return [];';
ok('mutant target present (decision-signal.js)', sigSrc.includes(tgt));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlv-'));
fs.writeFileSync(path.join(dir, 'decision-signal.js'), sigSrc.replace(tgt, 'if (prevIds === null || prevIds === undefined) prevIds = new Set();'));
fs.copyFileSync(path.join(root, 'lib', 'decisionfile.js'), path.join(dir, 'decisionfile.js'));
fs.copyFileSync(path.join(root, 'lib', 'safefs.js'), path.join(dir, 'safefs.js'));
fs.writeFileSync(path.join(dir, 'decision-reveal.js'), read(path.join(root, 'lib', 'decision-reveal.js')));
const RM = require(path.join(dir, 'decision-reveal.js')).Reveal;
{ const f = path.join(dir, 'd.jsonl'); fs.writeFileSync(f, q('a')); let shown = 0;
  new RM({ vscode: { commands: { executeCommand() {} } }, getFile: () => f, getView: () => ({ show: () => shown++ }), enabled: () => true, log() {} }).check();
  ok('RED arm: a reveal that counts the first look as new pulls the view open at start (the first-look check fails)', shown === 1); }

// ---- the view in a real browser ----
if (!findBrowser()) { console.log('SKIPPED (browser part): no Chrome or Edge found (set CHROME_PATH).'); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); }
const theme = read(path.join(root, 'tests/fixtures/theme.css')), css = read(path.join(root, 'media/decisions.css'));
const page = (jsFile, steps) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${theme}\n${css}</style></head><body><div id="root"></div>` +
  `<script>window.__posted=[];window.acquireVsCodeApi=()=>({getState:()=>({}),setState(){},postMessage(m){window.__posted.push(m)}});</script>` +
  `<script>${read(jsFile)}</script><script>${steps}</script><pre id="out"></pre></body></html>`;
const Q = (id, extra) => ({ id, state: 'open', question: 'Question ' + id + '?', asker: 'job-' + id, asked_at: '2026-03-02T09:00:00Z', options: [{ key: 'y', label: 'Yes', recommended: true }], blocks: '', ...extra });
const DONE = (id, delivery, extra) => ({ id, state: 'answered', question: 'Old ' + id + '?', answer: 'Yes', answered_at: '2026-03-02T09:20:11.000Z', delivery, ...extra });
const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return new Promise(r => setTimeout(r, 40)); };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const open = () => { const s = $('details.sect'); return s ? s.open : null; };
  const res = {}; const Q = ${JSON.stringify(Q('X'))}; const mkQ = id => ({ ...Q, id, question: 'Question ' + id + '?' });
  const dl = (late, read) => ({ savedAt: '2026-03-02T09:20:11.000Z', read: !!read, readBy: read ? 'export-job' : null, readAt: read ? '2026-03-02T09:20:40.000Z' : null, late: !!late });
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [], done: [] });
  res.startCollapsed = open() === false; res.summary0 = $('details.sect summary').textContent;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [mkQ('a')], done: [] });
  res.openedOnNew = open() === true; res.summary1 = $('details.sect summary').textContent;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [mkQ('a'), mkQ('b')], done: [] });
  res.openTwo = open() === true;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [mkQ('b')], done: [] });
  res.openOneLeft = open() === true;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [], done: [] });
  res.collapsedAfterLast = open() === false;
  res.emptyText = ($('.empty') || {}).textContent;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [mkQ('c')], done: [] });
  res.reopened = open() === true;
  const s = $('details.sect'); s.open = false; await new Promise(r => setTimeout(r, 60));
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [mkQ('c')], done: [] });
  res.manualCloseKept = open() === false;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [mkQ('c'), mkQ('d')], done: [] });
  res.newOpensAgain = open() === true;
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [], done: [] });
  // delivery
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [], done: [
    { ...${JSON.stringify(DONE('r', null))}, id: 'r', delivery: dl(false, true) },
    { ...${JSON.stringify(DONE('u', null))}, id: 'u', delivery: dl(true, false) },
    { ...${JSON.stringify(DONE('s', null))}, id: 's', delivery: dl(false, false) } ] });
  $('details.done').open = true;
  res.rows = $$('.done .row').map(r => ({ deliv: (r.querySelector('.deliv') || {}).textContent || '', late: !!r.querySelector('.deliv.late') }));
  res.lateline = ($('.lateline') || {}).textContent || '';
  res.doneSummary = $('details.done summary').textContent;
  res.lateColourClass = !!$('.deliv.late .unread');
  res.noSide = document.documentElement.scrollWidth <= window.innerWidth + 1;
  res.w = window.innerWidth;
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;
const hhmm = '\\d{1,2}:\\d{2}(?: ?[AaPp][Mm])?';
for (const w of [390, 1280]) {
  const r = runPage(page(path.join(root, 'media/decisions.js'), STEPS), w, 700);
  const t = n => `${w}px: ${n}`;
  if (r.scriptError) { ok(t('page script ran'), false, r.scriptError.slice(0, 300)); continue; }
  ok(t('with nothing open the section is collapsed and counts 0'), r.startCollapsed && r.summary0 === 'Open decisions (0)', r.summary0);
  ok(t('a new open question opens the section by itself'), r.openedOnNew === true && r.summary1 === 'Open decisions (1)');
  ok(t('it stays open while a question is still open'), r.openTwo === true && r.openOneLeft === true);
  ok(t('when the last open question is answered the section collapses by itself'), r.collapsedAfterLast === true && /Nothing is waiting/.test(r.emptyText));
  ok(t('a later new question opens it again'), r.reopened === true);
  ok(t('a section the reader closed stays closed on a refresh with the same questions, and opens for a new one'), r.manualCloseKept === true && r.newOpensAgain === true);
  ok(t('Answer saved HH:MM, then Read by <who> HH:MM'), new RegExp('^Answer saved ' + hhmm + ' · Read by export-job ' + hhmm + '$').test(r.rows[0].deliv) && !r.rows[0].late, r.rows[0].deliv);
  ok(t('no read line after the wait: "not read yet" in the warning style'), new RegExp('^Answer saved ' + hhmm + ' · not read yet$').test(r.rows[1].deliv) && r.rows[1].late && r.lateColourClass, r.rows[1].deliv);
  ok(t('inside the wait: just "Answer saved HH:MM"'), new RegExp('^Answer saved ' + hhmm + '$').test(r.rows[2].deliv) && !r.rows[2].late, r.rows[2].deliv);
  ok(t('the count of unread answers is shown, the done list keeps its old title'), r.lateline === '1 answer not read yet' && r.doneSummary === 'Answered or acted on (3)', r.lateline + ' | ' + r.doneSummary);
  ok(t('no sideways scroll'), r.noSide === true);
}
// RED arm: a view that never collapses
const js = read(path.join(root, 'media/decisions.js'));
const t1 = 'if (!data.open.length) sectOpen = false;';
ok('mutant target present (decisions.js)', js.includes(t1));
fs.writeFileSync(path.join(dir, 'decisions.js'), js.replace(t1, ''));
const m = runPage(page(path.join(dir, 'decisions.js'), STEPS), 390, 700);
ok('RED arm: a view that never collapses (last answer given, section still expanded) fails the collapse check', !m.scriptError && m.collapsedAfterLast === false && m.openedOnNew === true);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
