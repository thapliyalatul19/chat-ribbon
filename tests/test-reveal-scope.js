// 0.3.4: a new decision reveals the Open decisions view only in the window that should show it (chatRibbon.revealScope).
//   chat-windows (default): a window that holds a Claude Code chat tab, or has a live Claude Code session in one of its folders
//   this-window: the window where the reader last clicked or typed in a ribbon view
//   all: every window (the behaviour before 0.3.4)
// Two fake windows run the real activate() against one decision file and one shared globalState.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const fake = require('./fake-vscode');
const R = require('../lib/decision-reveal');

let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c || !i ? '' : '  — ' + i}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function begin(w, { chatTab, settings = {}, globalState }) {
  const real = global.setInterval, ticks = [];
  global.setInterval = (fn, ms, ...r) => { if (ms === 5000) ticks.push(fn); return real(fn, ms, ...r); };
  try {
    const h = fake.start({ workspace: w.workspace, chatTab, globalState, settings: { 'chatRibbon.projectsDir': w.projects, 'chatRibbon.decisionFile': w.decisionFile, ...settings } });
    const view = h.open('chatRibbon.decisions');
    return { h, view, tick: () => ticks.forEach(f => f()) };
  } finally { global.setInterval = real; }
}

async function twoWindows(settings, act) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-scope-'));
  const w = { workspace: path.join(tmp, 'ws'), projects: path.join(tmp, 'projects'), decisionFile: path.join(tmp, 'd.jsonl') };
  fs.mkdirSync(w.workspace); fs.mkdirSync(w.projects); fs.writeFileSync(w.decisionFile, '');
  const gs = fake.fakeGlobalState();
  const A = begin(w, { chatTab: true, settings, globalState: gs });      // holds a Claude Code chat
  const B = begin(w, { chatTab: false, settings, globalState: gs });     // no chat in it
  try {
    A.tick(); B.tick();                                                  // first look: nothing is new
    if (act) await act({ A, B, w });
    fs.appendFileSync(w.decisionFile, JSON.stringify({ id: 'n1', state: 'open', question: 'A new one?', asked_at: new Date().toISOString() }) + '\n');
    A.tick(); B.tick(); await sleep(30);
    return { a: A.view.shown.length, b: B.view.shown.length };
  } finally { A.h.dispose(); B.h.dispose(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a watcher may hold it */ } }
}

(async () => {
  // ---- two windows through the real extension ----
  let r = await twoWindows({});
  ok('chat-windows (default): only the window with a Claude Code tab reveals', r.a === 1 && r.b === 0, JSON.stringify(r));
  r = await twoWindows({ 'chatRibbon.revealScope': 'all' });
  ok('all: both windows reveal', r.a === 1 && r.b === 1, JSON.stringify(r));
  r = await twoWindows({ 'chatRibbon.revealScope': 'this-window' }, ({ B }) => { B.view.receive({ type: 'keep', id: 'nothing' }); });
  ok('this-window after a click in window B: only B reveals', r.a === 0 && r.b === 1, JSON.stringify(r));
  r = await twoWindows({ 'chatRibbon.revealScope': 'this-window' });
  ok('this-window with no click anywhere: nobody reveals', r.a === 0 && r.b === 0, JSON.stringify(r));

  // ---- the rule on its own ----
  const base = { scope: () => 'chat-windows', hasChatTab: () => false, liveSessions: () => [], folders: () => [], platform: 'win32', lastWindow: () => undefined, windowId: 'w1' };
  const may = o => R.makeMayReveal({ ...base, ...o })();
  const kill = alive => pid => { if (alive.includes(pid)) return true; const e = new Error('no such process'); e.code = 'ESRCH'; throw e; };
  ok('a live session in an open folder counts; the folder is reported as C:\\Users\\x and c:\\Users\\x', may({ liveSessions: () => [{ pid: 7, cwd: 'c:\\Users\\x' }], folders: () => ['C:\\Users\\x'], kill: kill([7]) }) === true);
  ok('a session in a folder below an open folder counts', may({ liveSessions: () => [{ pid: 7, cwd: 'C:\\Users\\x\\app\\src' }], folders: () => ['C:\\Users\\x'], kill: kill([7]) }) === true);
  ok('a session in a sibling folder with the same start does not count', may({ liveSessions: () => [{ pid: 7, cwd: 'C:\\Users\\xyz' }], folders: () => ['C:\\Users\\x'], kill: kill([7]) }) === false);
  ok('a session with a dead pid does not count', may({ liveSessions: () => [{ pid: 8, cwd: 'C:\\Users\\x' }], folders: () => ['C:\\Users\\x'], kill: kill([]) }) === false);
  const eperm = () => { const e = new Error('not permitted'); e.code = 'EPERM'; throw e; };
  ok('a pid that answers "not permitted" is alive', may({ liveSessions: () => [{ pid: 9, cwd: 'C:\\Users\\x' }], folders: () => ['C:\\Users\\x'], kill: eperm }) === true);
  ok('on Linux the comparison keeps case', may({ platform: 'linux', liveSessions: () => [{ pid: 7, cwd: '/home/X' }], folders: () => ['/home/x'], kill: kill([7]) }) === false);
  ok('a probe that throws means "no": never an exception', may({ liveSessions: () => { throw new Error('boom'); }, folders: () => ['C:\\x'] }) === false);
  ok('a chat tab alone is enough', may({ hasChatTab: () => true }) === true);
  ok('this-window: true only for the stored window id', may({ scope: () => 'this-window', lastWindow: () => ({ window: 'w1', at: 1 }) }) === true && may({ scope: () => 'this-window', lastWindow: () => ({ window: 'w2', at: 1 }) }) === false);

  // ---- the session files ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-sess-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ pid: process.pid, cwd: 'C:\\Users\\x' }));
    fs.writeFileSync(path.join(dir, 'bad.json'), '{ not json');
    fs.writeFileSync(path.join(dir, 'odd.json'), JSON.stringify({ pid: 'x', cwd: 5 }));
    fs.writeFileSync(path.join(dir, 'dead.json'), JSON.stringify({ pid: 2147483646, cwd: 'C:\\Users\\x' }));
    fs.writeFileSync(path.join(dir, 'note.txt'), 'x');
    const list = R.readSessions(dir);
    ok('session files: bad JSON, odd fields and other files are skipped', list.length === 2 && list.every(s => Number.isInteger(s.pid)), JSON.stringify(list));
    ok('session files: this process is alive, a pid far above any real one is not', R.alive(process.pid) === true && R.alive(2147483646) === false);
    ok('session files: a missing folder gives an empty list', R.readSessions(path.join(dir, 'nope')).length === 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  // ---- Reveal still records the ids when it may not reveal ----
  {
    const rows = []; let allow = false, shown = 0;
    const rv = new R.Reveal({ vscode: { commands: { executeCommand() {} } }, getOpenRows: () => rows, getFile: () => 'f', getView: () => ({ show: () => shown++ }), enabled: () => true, mayReveal: () => allow, log() {} });
    rv.check(); rows.push({ id: 'a' }); rv.check();
    ok('a window that may not reveal does not reveal', shown === 0);
    allow = true; rv.check();
    ok('the question it skipped is not revealed later when the window changes', shown === 0);
    rows.push({ id: 'b' }); rv.check();
    ok('a question that arrives after that is revealed', shown === 1);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL  ' + (e && e.stack || e)); process.exit(1); });
