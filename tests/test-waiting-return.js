// 0.3.8: "Chats waiting on you" comes back after it has emptied. With hideEmptySections (on by default) the view is hidden
// while its list is empty; VS Code then disposes the view. In 0.3.7 that dispose stopped the only scan timer, so the count
// stayed 0, the view's `when` key (chatRibbon.hasWaiting) stayed false and the view never came back in that window.
// The scan timer is captured here (setInterval is replaced) and fired by hand: no waiting 30 s, no real process but this one.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { WaitingView } = require('../lib/waiting-host');
const fake = require('./fake-vscode');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i !== undefined && !c ? '  got ' + JSON.stringify(i) : ''}`); };

// ---- a fake timer: every setInterval is recorded; tick() runs the live ones ----
const realSet = global.setInterval, realClear = global.clearInterval;
const live = new Set();
global.setInterval = (fn, ms) => { const t = { fn, ms, unref() { return t; } }; live.add(t); return t; };
global.clearInterval = t => { live.delete(t); };
const tick = () => { for (const t of [...live]) t.fn(); };

// ---- invented chats: claude folder = base, base/projects = projects folder, base/sessions = running chats ----
const id = n => `0000000${n}-0000-4000-8000-000000000000`.slice(-36);
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-'));
const root = path.join(base, 'projects'), proj = path.join(root, 'proj'), sessions = path.join(base, 'sessions');
fs.mkdirSync(proj, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
const iso = ms => new Date(ms).toISOString();
// An AskUserQuestion record: waiting at once (a plain-text question waits 15 s first, in case the reply is still being written).
function chat(n) {
  const t = Date.now() - 60000;
  const recs = [
    { type: 'user', timestamp: iso(t - 1000), cwd: '/home/you/app', message: { role: 'user', content: 'go' } },
    { type: 'assistant', timestamp: iso(t), cwd: '/home/you/app', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'ask' + n, name: 'AskUserQuestion', input: { questions: [{ question: 'Which colour, chat ' + n + '?' }] } }] } },
  ];
  fs.writeFileSync(path.join(proj, id(n) + '.jsonl'), recs.map(r => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(sessions, (900000 + n) + '.json'), JSON.stringify({ pid: 900000 + n, sessionId: id(n), cwd: '/home/you/app' }));
}
// The chat's process ended: its sessions file stays (as after a crash), the process is gone. With every file's process gone the
// list is empty, not the 24 h fallback (lib/waiting.js).
const dead = new Set();
const stops = n => dead.add(900000 + n);
const alive = pid => fs.existsSync(path.join(sessions, pid + '.json')) && !dead.has(pid);

(async () => {
  try {
    // ---- the view host alone ----
    chat(1);
    const counts = [];
    const vscode = { workspace: { getConfiguration: () => ({ get: () => undefined, inspect: () => ({}) }) }, window: {}, env: {}, extensions: {},
      Uri: { joinPath: (b, ...p) => ({ fsPath: [b.fsPath || b, ...p].join('/') }) } };
    const v = new WaitingView({ vscode, extensionUri: { fsPath: 'x' }, projectsRoot: () => root, log: () => {}, onCount: n => counts.push(n) });
    v.getScanner().o.pidAlive = alive;
    const fv = fake.fakeView(true);
    v.resolveWebviewView(fv);
    v.refresh(true);
    ok('setup: one running chat waits, the count is 1', counts[counts.length - 1] === 1, counts);
    stops(1); v.refresh(true);
    ok('setup: that chat stops, the count is 0', counts[counts.length - 1] === 0, counts);
    fv.disposers.forEach(f => f());                       // hideEmptySections hides the view; VS Code disposes it
    ok('after the view is disposed the scan timer still runs (every 30 s)', live.size === 1 && [...live][0].ms === 30000, [...live].map(t => t.ms));
    ok('after the view is disposed the host lets go of it', v.view === null);
    chat(2);
    const before = counts.length, postedBefore = fv.posted.length, badgeBefore = fv.badge; tick();
    ok('a chat starts waiting: the next timer tick reports count 1 (0.3.7: no tick, stays 0)', counts.length > before && counts[counts.length - 1] === 1, counts.slice(before));
    ok('nothing is posted to the disposed view and its badge is not touched', fv.posted.length === postedBefore && fv.badge === badgeBefore, fv.posted.length - postedBefore);
    const fv2 = fake.fakeView(true);
    v.resolveWebviewView(fv2); fv2.receive({ type: 'ready' });
    const d = fv2.last('data');
    ok('the view comes back and lists that chat', !!d && d.rows.length === 1 && d.rows[0].id === id(2), d);
    ok('one timer only, at the view rate (10 s)', live.size === 1 && [...live][0].ms === 10000, [...live].map(t => t.ms));
    fv.disposers.forEach(f => f());                       // a late dispose of the OLD view must not touch the new one
    ok('a late dispose of an old view leaves the new view and its 10 s timer alone', v.view === fv2 && live.size === 1 && [...live][0].ms === 10000);
    v.release(); v.stop();
    ok('release + stop: no timer left', live.size === 0);
    stops(2);

    // ---- the whole extension: the `when` key comes back ----
    chat(3);
    const h = fake.start({ settings: { 'chatRibbon.projectsDir': root } });
    try {
      const wv = h.providers.get('chatRibbon.waiting');
      wv.getScanner().o.pidAlive = alive;
      const view = h.open('chatRibbon.waiting');
      wv.refresh(true); await new Promise(r => setTimeout(r, 5));
      ok('extension: one waiting chat, hasWaiting is true', h.log.contexts['chatRibbon.hasWaiting'] === true, h.log.contexts['chatRibbon.hasWaiting']);
      stops(3); wv.refresh(true); await new Promise(r => setTimeout(r, 5));
      ok('extension: the list empties, hasWaiting is false (the view hides)', h.log.contexts['chatRibbon.hasWaiting'] === false);
      view.disposers.forEach(f => f());
      chat(4); tick(); await new Promise(r => setTimeout(r, 5));
      ok('extension: empty -> hidden -> a chat starts waiting -> hasWaiting is true again (the view comes back)', h.log.contexts['chatRibbon.hasWaiting'] === true, h.log.contexts['chatRibbon.hasWaiting']);
      const back = h.open('chatRibbon.waiting'), dd = back.last('data');
      ok('extension: the returned view lists that chat', !!dd && dd.rows.some(r => r.id === id(4)), dd);
    } finally { h.dispose(); }
  } catch (e) { fail++; console.log('FAIL  threw ' + (e && e.stack || e)); }
  finally {
    global.setInterval = realSet; global.clearInterval = realClear;
    try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
