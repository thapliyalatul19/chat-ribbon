// 0.3.4: the Open decisions view shows the real state. Four things:
//   1. the empty text names the working sources (an add-on source alone no longer says "No decision file is set."),
//   2. an answer click changes the card at once and folds it 2 s after the host says it worked,
//   3. the two lists hide when empty (context keys + `when` clauses) and the Ribbon title carries the counts,
//   4. the keys are set before a reveal, and the waiting scan runs while its view is hidden.
// The page cases run in headless Chrome or Edge with a fake clock (no browser: the page cases print SKIPPED, the host cases still run).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const { root } = require('./pagebuilder');
const fake = require('./fake-vscode');
const pkg = require('../package.json');

let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c || !i ? '' : '  — ' + i}`); };
const read = f => fs.readFileSync(f, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------- page cases ----------------
const opts = [{ key: 'publish', label: 'Publish', recommended: true }, { key: 'hold', label: 'Hold', recommended: false }];
const rowA = { id: 'q-1', state: 'open', question: 'Publish the report?', asker: 'Export job', asked_at: '2026-03-02T09:00:00Z', blocks: '', options: opts };
const rowB = { id: 'q-2', state: 'open', question: 'Keep the old colour?', asker: 'Export job', asked_at: '2026-03-02T10:00:00Z', blocks: '', options: opts };

const CLOCK = `window.__q=[];window.__now=0;window.setTimeout=(f,ms)=>{window.__q.push({f,at:window.__now+(ms||0)});return window.__q.length};
window.__tick=ms=>{window.__now+=ms;for(;;){const i=window.__q.findIndex(x=>x.at<=window.__now);if(i<0)break;const x=window.__q.splice(i,1)[0];x.f();}};`;

const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return Promise.resolve(); };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const res = {};
  const A = __A__, B = __B__;
  // 1. empty text for four source sets
  const emptyOf = async (sources, file) => { await post({ type: 'data', file, error: null, open: [], done: [], sources, n: Math.random() }); return $('.empty').textContent; };
  res.addonOnly = await emptyOf([{ id: 'ops', label: 'Ops queue' }], '');
  res.fileOnly = await emptyOf([{ id: 'file', label: 'Decision file' }], '/x/d.jsonl');
  res.both = await emptyOf([{ id: 'file', label: 'Decision file' }, { id: 'ops', label: 'Ops queue' }], '/x/d.jsonl');
  res.none = await emptyOf([], '');
  // 2. answer click shows at once
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [A, B], done: [], sources: [{ id: 'file', label: 'Decision file' }] });
  $('.opt.rec').click();
  res.headAtOnce = $('.asker').textContent;
  res.chosenAtOnce = $$('.opt.chosen').map(b => b.textContent);
  res.allDisabled = $$('.opt').every(b => b.disabled);
  res.posted = window.__posted.filter(m => m.type === 'answer').length;
  // the host sends the list again while the card waits: it must stay answered
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [A, B], done: [], sources: [{ id: 'file', label: 'Decision file' }], again: 1 });
  res.headAfterList = $('.asker').textContent;
  await post({ type: 'result', id: 'q-1', saved: true, message: '' });
  window.__tick(1999); await post({ type: 'noop' });
  res.before2s = $('.question').textContent;
  window.__tick(1); await post({ type: 'noop' });
  res.after2s = $('.question').textContent; res.countAfter = $('.count').textContent;
  // the host's next list no longer holds the row
  await post({ type: 'data', file: '/x/d.jsonl', error: null, open: [B], done: [], sources: [{ id: 'file', label: 'Decision file' }], again: 2 });
  res.afterDrop = $('.question').textContent;
  // a refused answer undoes the marking
  $('.opt:not(.rec)').click();
  res.failHead1 = $('.asker').textContent;
  await post({ type: 'result', id: 'q-2', saved: false, message: 'Already answered: x' });
  res.failHead2 = $('.asker').textContent;
  res.failChosen = $$('.opt.chosen').length;
  res.failEnabled = $$('.opt').every(b => !b.disabled);
  res.failNote = $('.note').textContent;
  // a typed answer is marked too
  const ta = $('textarea'); ta.value = 'my words'; ta.dispatchEvent(new Event('input'));
  $('button.primary').click();
  res.typedHead = $('.asker').textContent;
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;

function page(jsFile) {
  const steps = STEPS.replace('__A__', JSON.stringify(rowA)).replace('__B__', JSON.stringify(rowB));
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${read(path.join(root, 'tests/fixtures/theme.css'))}\n${read(path.join(root, 'media/decisions.css'))}</style></head><body><div id="root"></div><pre id="out"></pre>
<script>window.__posted=[];window.acquireVsCodeApi=()=>({postMessage(m){window.__posted.push(m)}});${CLOCK}</script>
<script>${read(jsFile)}</script><script>${steps}</script></body></html>`;
}

function pageCases() {
  if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). The page cases did not run.'); return; }
  const r = runPage(page(path.join(root, 'media/decisions.js')), 420, 700);
  if (r.scriptError) throw new Error(r.scriptError);
  ok('empty text: an add-on source alone is named, not "No decision file is set."', r.addonOnly === 'Nothing is waiting on you (Ops queue).', r.addonOnly);
  ok('empty text: the decision file alone is named', r.fileOnly === 'Nothing is waiting on you (Decision file).', r.fileOnly);
  ok('empty text: both sources are named', r.both === 'Nothing is waiting on you (Decision file, Ops queue).', r.both);
  ok('empty text: no source says "No decision file is set."', r.none === 'No decision file is set.', r.none);
  ok('answer click: the header says "Answered: <option> <HH:MM>" before the host replied', /^Answered: Publish \d{2}:\d{2}(?: [AP]M)?$/.test(r.headAtOnce), r.headAtOnce);
  ok('answer click: the clicked option is marked chosen, every option is off, one answer posted', r.chosenAtOnce.length === 1 && /Publish/.test(r.chosenAtOnce[0]) && r.allDisabled && r.posted === 1, JSON.stringify([r.chosenAtOnce, r.allDisabled, r.posted]));
  ok('answer click: a new list that still holds the row does not draw it unanswered again', /^Answered: Publish/.test(r.headAfterList), r.headAfterList);
  ok('answer click: saved -> the card is still there at 1999 ms and gone at 2000 ms', /Publish the report/.test(r.before2s) && /old colour/.test(r.after2s) && r.countAfter === '1 of 1', JSON.stringify([r.before2s, r.after2s, r.countAfter]));
  ok('answer click: after the host drops the row the next card stays', /old colour/.test(r.afterDrop), r.afterDrop);
  ok('answer click: a refused answer is marked at once, then undone with the message and the buttons on', /^Answered: Hold/.test(r.failHead1) && r.failHead2 === 'Export job' && r.failChosen === 0 && r.failEnabled && r.failNote === 'NOT recorded: Already answered: x', JSON.stringify([r.failHead1, r.failHead2, r.failChosen, r.failEnabled, r.failNote]));
  ok('answer click: a typed answer changes the header too', /^Answered: my words \d{2}:\d{2}(?: [AP]M)?$/.test(r.typedHead), r.typedHead);
}

// ---------------- host cases ----------------
function world(extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-d034-'));
  const workspace = path.join(tmp, 'ws'), projects = path.join(tmp, 'projects'), decisionFile = path.join(tmp, 'd.jsonl');
  fs.mkdirSync(workspace); fs.mkdirSync(projects); fs.writeFileSync(decisionFile, '');
  return { tmp, workspace, projects, decisionFile, ...extra };
}
function begin(w, { file = true, settings = {}, chatTab = true } = {}) {
  const real = global.setInterval, ticks = [];
  global.setInterval = (fn, ms, ...r) => { if (ms === 5000) ticks.push(fn); return real(fn, ms, ...r); };
  try {
    const h = fake.start({ workspace: w.workspace, chatTab, settings: { 'chatRibbon.projectsDir': w.projects, ...(file ? { 'chatRibbon.decisionFile': w.decisionFile } : {}), ...settings } });
    return { h, ticks, tick: () => ticks.forEach(f => f()) };
  } finally { global.setInterval = real; }
}
const addOn = (api, id, rows) => api.registerDecisionSource({ id, label: id.toUpperCase(), list: () => rows, answer: () => ({ ok: true }) });
const openRow = id => ({ id, state: 'open', question: 'Question ' + id + '?', asked_at: new Date().toISOString() });

async function hostCases() {
  const wh = require('../lib/waiting-host');
  const RealWaiting = wh.WaitingView;
  let captured = null, started = 0;
  wh.WaitingView = class { constructor(d) { captured = d; } start() { started++; } stop() {} resolveWebviewView() {} refresh() {} };
  const cleanup = [];
  try {
    // sources the view is told about
    {
      const w = world(); const s = begin(w, { file: false }); cleanup.push(s, w);
      let v = s.h.open('chatRibbon.decisions');
      ok('sources: none registered -> an empty list', JSON.stringify(v.last('data').sources) === '[]', JSON.stringify(v.last('data').sources));
      addOn(s.h.api, 'ops', []);
      v = s.h.open('chatRibbon.decisions');
      ok('sources: an add-on source alone is listed with its label, the file is not', JSON.stringify(v.last('data').sources) === '[{"id":"ops","label":"OPS"}]', JSON.stringify(v.last('data').sources));
      const w2 = world(); const s2 = begin(w2); cleanup.push(s2, w2);
      const v2 = s2.h.open('chatRibbon.decisions');
      ok('sources: the file alone is listed', JSON.stringify(v2.last('data').sources.map(x => x.id)) === '["file"]', JSON.stringify(v2.last('data').sources));
      addOn(s2.h.api, 'ops', []);
      const v3 = s2.h.open('chatRibbon.decisions');
      ok('sources: the file and an add-on are both listed', JSON.stringify(v3.last('data').sources.map(x => x.id)) === '["file","ops"]', JSON.stringify(v3.last('data').sources));
    }
    // hide-empty: package.json
    {
      const views = pkg.contributes.views.chatRibbon, dec = views.find(v => v.id === 'chatRibbon.decisions'), wait = views.find(v => v.id === 'chatRibbon.waiting');
      ok('package.json: Open decisions hides when empty (and still needs a source)', dec.when === 'chatRibbon.hasDecisionFile && (chatRibbon.hasOpenDecisions || !config.chatRibbon.hideEmptySections)', dec.when);
      ok('package.json: Chats waiting on you hides when empty', wait.when === 'chatRibbon.hasWaiting || !config.chatRibbon.hideEmptySections', wait.when);
      const p = pkg.contributes.configuration.properties['chatRibbon.hideEmptySections'];
      ok('package.json: hideEmptySections is a boolean, on by default', p && p.type === 'boolean' && p.default === true);
    }
    // hide-empty: context keys, description, scan while hidden
    {
      const w = world(); started = 0; const s = begin(w); cleanup.push(s, w);
      ok('hidden view: the waiting scan starts at activate (waitingAlert is off, no view was opened)', started >= 1 && s.h.log.contexts['chatRibbon.waiting'] === undefined, 'started=' + started);
      const rail = s.h.open('chatRibbon.promptRail');
      s.tick();
      ok('0 rows: both keys are false', s.h.log.contexts['chatRibbon.hasOpenDecisions'] === false && s.h.log.contexts['chatRibbon.hasWaiting'] === false, JSON.stringify(s.h.log.contexts));
      ok('0 rows: the Ribbon title reads "decisions 0 · waiting 0"', /decisions 0 · waiting 0/.test(rail.description), rail.description);
      fs.appendFileSync(w.decisionFile, JSON.stringify(openRow('r1')) + '\n');
      s.tick(); await sleep(5);
      ok('one open row appears: hasOpenDecisions turns true without any click', s.h.log.contexts['chatRibbon.hasOpenDecisions'] === true, JSON.stringify(s.h.log.contexts));
      ok('one open row: the title says "decisions 1"', /decisions 1 /.test(rail.description), rail.description);
      captured.onCount(2); await sleep(5);
      ok('onCount(2): hasWaiting is true and the title says "waiting 2"', s.h.log.contexts['chatRibbon.hasWaiting'] === true && /waiting 2/.test(rail.description), s.h.log.contexts['chatRibbon.hasWaiting'] + ' | ' + rail.description);
      captured.onCount(0); await sleep(5);
      ok('onCount(0): hasWaiting turns false again and the title says "waiting 0"', s.h.log.contexts['chatRibbon.hasWaiting'] === false && /waiting 0/.test(rail.description), rail.description);
      ok('the answered-chats dep and the count dep are passed to the waiting view', typeof captured.answeredChats === 'function' && typeof captured.onCount === 'function');
    }
    // the reveal waits for setContext
    {
      const w = world(); const s = begin(w); cleanup.push(s, w);
      const v = s.h.open('chatRibbon.decisions');
      s.tick();                                   // first look: nothing is new
      let release; const gate = new Promise(r => { release = r; });
      s.h.answers.setContextGate = async args => { if (args[0] === 'chatRibbon.hasOpenDecisions' && args[1] === true) await gate; };
      fs.appendFileSync(w.decisionFile, JSON.stringify(openRow('r2')) + '\n');
      s.tick(); await sleep(10);
      ok('reveal: not called while setContext(hasOpenDecisions, true) has not resolved', v.shown.length === 0 && s.h.log.contexts['chatRibbon.hasOpenDecisions'] !== true, JSON.stringify(v.shown));
      release(); await sleep(20);
      ok('reveal: called after it resolved, with the key already true', v.shown.length === 1 && s.h.log.contexts['chatRibbon.hasOpenDecisions'] === true, JSON.stringify(v.shown));
    }
    // answering the last open question of an add-on: the view must stay long enough to show "Answered"
    {
      const w = world(); const s = begin(w, { file: false }); cleanup.push(s, w);
      const rows = [openRow('last')];
      s.h.api.registerDecisionSource({ id: 'ops', label: 'OPS', list: () => rows, answer: () => { rows[0].state = 'answered'; rows[0].answered_at = new Date().toISOString(); return { ok: true }; } });
      const v = s.h.open('chatRibbon.decisions'); s.tick(); await sleep(10);
      ok('last answer: with one open add-on row the view key is true', s.h.log.contexts['chatRibbon.hasOpenDecisions'] === true, JSON.stringify(s.h.log.contexts));
      v.receive({ type: 'answer', id: v.last('data').open[0].id, text: 'yes' }); await sleep(100);
      ok('last answer: 100 ms after the answer the view is still there (key true) and the title says "decisions 0"', s.h.log.contexts['chatRibbon.hasOpenDecisions'] === true && /decisions 0 /.test(s.h.log.contexts['chatRibbon.hasOpenDecisions'] === true ? s.h.open('chatRibbon.promptRail').description : ''), JSON.stringify(s.h.log.contexts));
      await sleep(2600);
      ok('last answer: after the 2 s fold the key turns false', s.h.log.contexts['chatRibbon.hasOpenDecisions'] === false, JSON.stringify(s.h.log.contexts));
    }
  } finally {
    wh.WaitingView = RealWaiting;
    for (const x of cleanup) { if (x.h) x.h.dispose(); else try { fs.rmSync(x.tmp, { recursive: true, force: true }); } catch { /* a watcher may hold it */ } }
  }
}

(async () => {
  pageCases();
  await hostCases();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL  ' + (e && e.stack || e)); process.exit(1); });
