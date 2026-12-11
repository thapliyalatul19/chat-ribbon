// 0.3.4: a decision row of kind "step" draws as a card with RUN and "Skip for now"; the source runs it, the ribbon never does.
//   - the add-on API copies the new row fields and keeps every open row when a source also returns many answered rows,
//   - the host runs the source, forwards its lines and ignores a row key it does not hold,
//   - the page draws title, why, what you will see, file path, sha256, admin note, and the buttons the source can serve.
// The page cases run in headless Chrome or Edge with a fake clock (no browser: they print SKIPPED).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const { root } = require('./pagebuilder');
const fake = require('./fake-vscode');
const A = require('../lib/api');

let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c || !i ? '' : '  — ' + i}`); };
const read = f => fs.readFileSync(f, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SHA = 'a'.repeat(12) + 'b'.repeat(52);

// ---------------- hub (lib/api.js) ----------------
async function hubCases() {
  const mk = list => { const hub = new A.DecisionHub({ minGapMs: 0 }); hub.add({ id: 'ops', label: 'Ops', list, answer: () => ({ ok: true }) }, fn => ({ dispose: fn })); hub.poll(null, true); return hub; };
  const step = { title: 'Install the helper', why: 'It signs the build.', onScreen: 'A Windows prompt', file: 'C:\\tools\\helper.ps1', sha256: SHA, elevated: true, expectedLastLine: 'OK', extra: 'dropped' };
  let hub = mk(() => [{ id: 's1', state: 'open', question: 'q', kind: 'step', step, chat: 'c-1' }, { id: 's2', state: 'open', question: 'q2', kind: 'step', step: { title: '', file: '' } }]);
  const rows = hub.openRows();
  const s1 = rows.find(r => r.rid === 's1'), s2 = rows.find(r => r.rid === 's2');
  ok('row copy: kind, chat and every step field are kept', s1 && s1.kind === 'step' && s1.chat === 'c-1' && s1.step.title === 'Install the helper' && s1.step.onScreen === 'A Windows prompt' && s1.step.file === 'C:\\tools\\helper.ps1' && s1.step.sha256 === SHA && s1.step.elevated === true && s1.step.expectedLastLine === 'OK', JSON.stringify(s1));
  ok('row copy: unknown step fields are dropped, a step with no title or file is a plain row', s1 && !('extra' in s1.step) && s2 && s2.kind === undefined && s2.step === undefined, JSON.stringify(s2));
  ok('row copy: a source without run/skip gets no RUN or Skip flags on its step', s1.canRun === false && s1.canSkip === false);
  const long = 'x'.repeat(50000);
  hub = mk(() => [{ id: 'l', state: 'open', question: 'q', kind: 'step', step: { ...step, why: long, title: long, file: long } }]);
  const l = hub.openRows()[0];
  ok('row copy: step texts are size-capped', l.step.why.length <= 12000 && l.step.title.length <= 300 && l.step.file.length <= 1000, [l.step.why.length, l.step.title.length, l.step.file.length].join('/'));

  // row cap: 600 answered rows first, then 3 open ones
  const many = [];
  for (let i = 0; i < 600; i++) many.push({ id: 'a' + i, state: 'answered', question: 'old ' + i, answered_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), chat: 'chat-' + i });
  for (let i = 0; i < 3; i++) many.push({ id: 'o' + i, state: 'open', question: 'open ' + i });
  hub = mk(() => many);
  ok('row cap: 600 answered rows then 3 open rows keep all 3 open rows', hub.openRows().length === 3, String(hub.openRows().length));
  const closed = hub.closedChatRows();
  ok('row cap: the newest answered rows fill the rest (497) and closedChatRows reports chat + time', closed.length === 497 && closed.some(c => c.chat === 'chat-599' && c.at === Date.UTC(2026, 0, 1, 0, 0, 599)) && !closed.some(c => c.chat === 'chat-0'), String(closed.length));
  hub = mk(() => { const o = []; for (let i = 0; i < 700; i++) o.push({ id: 'p' + i, state: 'open', question: 'q' + i }); return o; });
  ok('row cap: more than 500 open rows keep 500', hub.openRows().length === 500, String(hub.openRows().length));
  hub = mk(() => [{ id: 'x', state: 'answered', question: 'q', answered_at: 'not a date', chat: 'c' }, { id: 'y', state: 'acted', question: 'q', answered_at: '2026-03-02T09:00:00Z', chat: 'c-y' }, { id: 'z', state: 'answered', question: 'q', answered_at: '2026-03-02T09:00:00Z' }, { id: 'w', state: 'open', question: 'q', chat: 'c-open' }]);
  ok('closedChatRows: only answered or acted rows with a chat and a readable time', JSON.stringify(hub.closedChatRows()) === JSON.stringify([{ chat: 'c-y', at: Date.parse('2026-03-02T09:00:00Z') }]), JSON.stringify(hub.closedChatRows()));
}

// ---------------- host ----------------
function world() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-step-'));
  const workspace = path.join(tmp, 'ws'), projects = path.join(tmp, 'projects'), decisionFile = path.join(tmp, 'd.jsonl');
  fs.mkdirSync(workspace); fs.mkdirSync(projects); fs.writeFileSync(decisionFile, '');
  return { tmp, workspace, projects, decisionFile };
}

async function hostCases() {
  const w = world();
  const real = path.join(w.tmp, 'helper.ps1'); fs.writeFileSync(real, '# helper');
  const calls = { run: [], skip: [] };
  let mode = 'ok';
  const rows = [
    { id: 'st1', state: 'open', question: 'Install?', kind: 'step', step: { title: 'Install', why: 'because', file: real, sha256: SHA } },
    { id: 'st2', state: 'open', question: 'Relative?', kind: 'step', step: { title: 'Relative', why: 'w', file: 'relative\\x.ps1', sha256: SHA } },
    { id: 'st3', state: 'open', question: 'Gone?', kind: 'step', step: { title: 'Gone', why: 'w', file: path.join(w.tmp, 'missing.ps1'), sha256: SHA } },
  ];
  const real0 = global.setInterval; global.setInterval = (f, ms, ...r) => real0(f, ms, ...r);
  const h = fake.start({ workspace: w.workspace, settings: { 'chatRibbon.projectsDir': w.projects, 'chatRibbon.decisionFile': w.decisionFile } });
  global.setInterval = real0;
  try {
    h.api.registerDecisionSource({
      id: 'ops', label: 'Ops', list: () => rows, answer: () => ({ ok: true }),
      run: async (rowId, onLine) => {
        calls.run.push(rowId);
        if (mode === 'throw') throw new Error('script crashed');
        onLine('one'); onLine('two'); onLine('three');
        return mode === 'ok' ? { ok: true, lastLine: 'three' } : { ok: false, lastLine: 'exit code 5' };
      },
      skip: (rowId, reason) => { calls.skip.push([rowId, reason]); },
    });
    const v = h.open('chatRibbon.decisions');
    const open = v.last('data').open;
    const st1 = open.find(r => r.rid === 'st1'), st2 = open.find(r => r.rid === 'st2'), st3 = open.find(r => r.rid === 'st3');
    ok('host: a step row reaches the page with its step and the flags for run and skip', st1 && st1.kind === 'step' && st1.canRun === true && st1.canSkip === true && st1.step.file === real);

    v.posted.length = 0; mode = 'ok';
    v.receive({ type: 'run', id: st1.id }); await sleep(30);
    const lines = v.posted.filter(m => m.type === 'stepLine').map(m => m.line), res = v.last('stepResult');
    ok('host: RUN calls the source with the row id and forwards each line to the card', JSON.stringify(calls.run) === '["st1"]' && JSON.stringify(lines) === '["one","two","three"]', JSON.stringify([calls.run, lines]));
    ok('host: a finished run tells the card ok and the last line', res && res.id === st1.id && res.ok === true && res.lastLine === 'three', JSON.stringify(res));

    mode = 'fail'; v.posted.length = 0;
    v.receive({ type: 'run', id: st1.id }); await sleep(30);
    ok('host: a run that reports failure tells the card ok:false with the last line', v.last('stepResult') && v.last('stepResult').ok === false && v.last('stepResult').lastLine === 'exit code 5');
    mode = 'throw'; v.posted.length = 0;
    v.receive({ type: 'run', id: st1.id }); await sleep(30);
    ok('host: a source that throws is a failed run with the error message', v.last('stepResult') && v.last('stepResult').ok === false && /script crashed/.test(v.last('stepResult').lastLine));

    // one run at a time per row
    let release; const gate = new Promise(r => { release = r; });
    h.api.registerDecisionSource({ id: 'slow', label: 'Slow', list: () => [{ id: 'sl', state: 'open', question: 'q', kind: 'step', step: { title: 'S', why: 'w', file: real, sha256: SHA } }], answer: () => ({ ok: true }), run: async () => { calls.run.push('sl'); await gate; return { ok: true, lastLine: 'done' }; } });
    await sleep(20);
    const sl = h.open('chatRibbon.decisions').last('data').open.find(r => r.rid === 'sl');
    const before = calls.run.length;
    v.receive({ type: 'run', id: sl.id }); v.receive({ type: 'run', id: sl.id }); await sleep(20);
    ok('host: a second RUN on a row that is already running does not start another run', calls.run.length === before + 1, String(calls.run.length - before));
    release(); await sleep(20);

    // unknown row keys and rows of the decision file
    const n = calls.run.length; v.posted.length = 0;
    v.receive({ type: 'run', id: 'no-such-row' }); v.receive({ type: 'run', id: '\u0000src\u0000ops\u0000nope' }); v.receive({ type: 'run', id: 'f-1' }); v.receive({ type: 'run' }); v.receive({ type: 'skip', id: 'no-such-row' }); v.receive({ type: 'showFile', id: 'no-such-row' });
    await sleep(30);
    ok('host: a page message naming an unknown row key is ignored', calls.run.length === n && calls.skip.length === 0 && !v.last('stepResult') && !h.log.commands.some(c => c.id === 'revealFileInOS'));

    // show file
    v.receive({ type: 'showFile', id: st1.id }); await sleep(10);
    const rv = h.log.commands.filter(c => c.id === 'revealFileInOS');
    ok('host: Show file reveals an absolute path that exists, read from the row the host holds', rv.length === 1 && rv[0].args[0].fsPath === real, JSON.stringify(rv));
    v.receive({ type: 'showFile', id: st2.id }); v.receive({ type: 'showFile', id: st3.id }); await sleep(10);
    ok('host: a relative path and a missing file are not revealed', h.log.commands.filter(c => c.id === 'revealFileInOS').length === 1);
    v.receive({ type: 'showFile', id: st1.id, file: 'C:\\Windows\\notepad.exe', path: 'C:\\Windows\\notepad.exe' }); await sleep(10);
    ok('host: a path sent by the page is never used', h.log.commands.filter(c => c.id === 'revealFileInOS').every(c => c.args[0].fsPath === real));

    // skip
    h.answers.inputBox = '  waiting for the vendor  ';
    v.receive({ type: 'skip', id: st1.id }); await sleep(30);
    ok('host: Skip asks for a reason and passes it to the source', calls.skip.length === 1 && calls.skip[0][0] === 'st1' && calls.skip[0][1] === 'waiting for the vendor', JSON.stringify(calls.skip));
    h.answers.inputBox = '   ';
    v.receive({ type: 'skip', id: st1.id }); await sleep(30);
    h.answers.inputBox = undefined;
    v.receive({ type: 'skip', id: st1.id }); await sleep(30);
    ok('host: an empty reason or a closed box cancels the skip', calls.skip.length === 1);
  } finally { h.dispose(); try { fs.rmSync(w.tmp, { recursive: true, force: true }); } catch { /* a watcher may hold it */ } }

  // a source without run or skip: no flags
  const w2 = world();
  const h2 = fake.start({ workspace: w2.workspace, settings: { 'chatRibbon.projectsDir': w2.projects, 'chatRibbon.decisionFile': w2.decisionFile } });
  try {
    h2.api.registerDecisionSource({ id: 'plain', label: 'Plain', list: () => [{ id: 'p', state: 'open', question: 'q', kind: 'step', step: { title: 'T', why: 'w', file: 'C:\\x.ps1', sha256: SHA } }], answer: () => ({ ok: true }) });
    const r = h2.open('chatRibbon.decisions').last('data').open[0];
    ok('host: a source with no run and no skip gives the page canRun and canSkip false', r.canRun === false && r.canSkip === false);
  } finally { h2.dispose(); try { fs.rmSync(w2.tmp, { recursive: true, force: true }); } catch { /* ignore */ } }
}

// ---------------- page ----------------
const CLOCK = `window.__q=[];window.__now=0;window.setTimeout=(f,ms)=>{window.__q.push({f,at:window.__now+(ms||0)});return window.__q.length};
window.__tick=ms=>{window.__now+=ms;for(;;){const i=window.__q.findIndex(x=>x.at<=window.__now);if(i<0)break;const x=window.__q.splice(i,1)[0];x.f();}};`;

const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return Promise.resolve(); };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const res = {}, rows = __ROWS__;
  const list = (...r) => ({ type: 'data', file: '', error: null, open: r, done: [], sources: [{ id: 'ops', label: 'Ops' }] });
  // full card
  await post(list(rows.full));
  res.title = $('.question').textContent; res.why = ($('.why') || {}).textContent; res.screen = ($('.onscreen') || {}).textContent;
  res.path = ($('.stepfile .path') || {}).textContent; res.show = !!$('a.showfile');
  res.sha = $('.sha').textContent; res.shaTitle = $('.sha').title; res.admin = ($('.elevated') || {}).textContent || '';
  res.buttons = $$('button').map(b => b.textContent);
  // relative path, no run, no admin
  await post(list(rows.plain));
  res.relShow = !!$('a.showfile'); res.relButtons = $$('button').map(b => b.textContent); res.relAdmin = !!$('.elevated');
  // RUN ok: three lines then folds
  await post(list(rows.full, rows.other));
  $('button.run').click();
  res.runPost = window.__posted.filter(m => m.type === 'run');
  res.runDisabled = $$('button.run, button.skip').every(b => b.disabled);
  for (const l of ['one', 'two', 'three']) await post({ type: 'stepLine', id: 'full', line: l });
  res.log = $('.steplog').textContent;
  await post({ type: 'stepResult', id: 'full', ok: true, lastLine: 'three' });
  res.done = $('.asker').textContent;
  window.__tick(1999); await post({ type: 'noop' }); res.stillThere = $('.question').textContent;
  window.__tick(1); await post({ type: 'noop' }); res.folded = $('.question').textContent;
  // RUN fails: message, RUN on again
  await post(list(rows.fail));
  $('button.run').click();
  await post({ type: 'stepResult', id: 'fail', ok: false, lastLine: 'exit code 5' });
  res.failMsg = $('.note.failed').textContent; res.failRun = !$('button.run').disabled;
  // 25 lines keep the last 20
  $('button.run').click();
  for (let i = 1; i <= 25; i++) await post({ type: 'stepLine', id: 'fail', line: 'L' + i });
  const ls = $('.steplog').textContent.split('\\n'); res.lineCount = ls.length; res.firstLine = ls[0]; res.lastLine = ls[ls.length - 1];
  // a line for an unknown row is ignored
  await post({ type: 'stepLine', id: 'nobody', line: 'x' });
  // skip posts the row key only
  await post({ type: 'stepResult', id: 'fail', ok: false, lastLine: 'again' });
  $('button.skip').click(); res.skipPost = window.__posted.filter(m => m.type === 'skip');
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;

function pageCases() {
  if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). The page cases did not run.'); return; }
  const base = { state: 'open', question: 'q', asker: 'Ops · Installer', asked_at: '2026-03-02T09:00:00Z', blocks: '', options: [], source: 'ops', kind: 'step' };
  const rows = {
    full: { ...base, id: 'full', canRun: true, canSkip: true, step: { title: 'Install the helper', why: 'It signs the build.', onScreen: 'A Windows prompt', file: 'C:\\tools\\helper.ps1', sha256: SHA, elevated: true } },
    plain: { ...base, id: 'plain', canRun: false, canSkip: false, step: { title: 'Read this', why: 'No run here.', file: 'tools\\helper.ps1', sha256: SHA } },
    other: { ...base, id: 'other', canRun: true, canSkip: false, step: { title: 'Second step', why: 'w', file: '/opt/x.sh', sha256: SHA } },
    fail: { ...base, id: 'fail', canRun: true, canSkip: true, step: { title: 'Fails', why: 'w', file: '/opt/y.sh', sha256: SHA } },
  };
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${read(path.join(root, 'tests/fixtures/theme.css'))}\n${read(path.join(root, 'media/decisions.css'))}</style></head><body><div id="root"></div><pre id="out"></pre>
<script>window.__posted=[];window.acquireVsCodeApi=()=>({postMessage(m){window.__posted.push(m)}});${CLOCK}</script>
<script>${read(path.join(root, 'media/decisions.js'))}</script><script>${STEPS.replace('__ROWS__', JSON.stringify(rows))}</script></body></html>`;
  const r = runPage(html, 420, 800);
  if (r.scriptError) throw new Error(r.scriptError);
  ok('page: a step row draws title, why, what you will see and the file path', r.title === 'Install the helper' && r.why === 'It signs the build.' && r.screen === 'What you will see: A Windows prompt' && r.path === 'C:\\tools\\helper.ps1', JSON.stringify([r.title, r.why, r.screen, r.path]));
  ok('page: an absolute path has a Show file link', r.show === true);
  ok('page: sha256 shows 12 characters, the full value is the tooltip', r.sha === 'sha256 ' + SHA.slice(0, 12) && r.shaTitle === SHA, r.sha);
  ok('page: elevated steps say a Windows prompt will appear', r.admin === 'Needs admin (a Windows prompt will appear)', r.admin);
  ok('page: RUN and Skip for now are shown when the source has both', r.buttons.includes('RUN') && r.buttons.includes('Skip for now'), JSON.stringify(r.buttons));
  ok('page: no run and no skip -> no RUN and no Skip button; a relative path has no Show file link; no admin line', !r.relButtons.includes('RUN') && !r.relButtons.includes('Skip for now') && r.relShow === false && r.relAdmin === false, JSON.stringify([r.relButtons, r.relShow, r.relAdmin]));
  ok('page: RUN posts the row key only and turns both buttons off', r.runPost.length === 1 && JSON.stringify(Object.keys(r.runPost[0]).sort()) === '["id","type"]' && r.runPost[0].id === 'full' && r.runDisabled);
  ok('page: the lines the source reports are shown, newest last', r.log === 'one\ntwo\nthree', JSON.stringify(r.log));
  ok('page: ok -> the header says "Done <time>", the card folds after 2000 ms', /^Done \d{2}:\d{2}(?: [AP]M)?$/.test(r.done) && r.stillThere === 'Install the helper' && r.folded === 'Second step', JSON.stringify([r.done, r.stillThere, r.folded]));
  ok('page: failed -> "Failed: <last line>" and RUN is on again', r.failMsg === 'Failed: exit code 5' && r.failRun === true, JSON.stringify([r.failMsg, r.failRun]));
  ok('page: only the last 20 lines are kept', r.lineCount === 20 && r.firstLine === 'L6' && r.lastLine === 'L25', JSON.stringify([r.lineCount, r.firstLine, r.lastLine]));
  ok('page: Skip for now posts the row key only (the host asks for the reason)', r.skipPost.length === 1 && r.skipPost[0].id === 'fail' && Object.keys(r.skipPost[0]).length === 2, JSON.stringify(r.skipPost));
}

(async () => {
  await hubCases();
  await hostCases();
  pageCases();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL  ' + (e && e.stack || e)); process.exit(1); });
