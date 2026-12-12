// The two 0.3.4 parts together: with the waiting view never opened, a running chat that starts waiting makes the hidden
// view appear by itself (context key chatRibbon.hasWaiting) and puts "waiting 1" in the Ribbon title, without a click.
// The real activate() runs on tests/fake-vscode.js; chats are synthetic files in a temp folder; the running chat is this test's own process.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const fake = require('./fake-vscode');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const tick = () => new Promise(r => setImmediate(r));

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cross034-'));
  const root = path.join(base, 'projects'), sessions = path.join(base, 'sessions');
  fs.mkdirSync(path.join(root, 'proj'), { recursive: true }); fs.mkdirSync(sessions);
  const sid = '00000001-0000-4000-8000-000000000000';
  const iso = ms => new Date(ms).toISOString();

  // Capture the timers activation starts, so the test drives the scan and no timer is left to the clock.
  const timers = [], realSet = global.setInterval, realClear = global.clearInterval;
  global.setInterval = (f, ms) => { const t = { f, ms, unref() {}, ref() {} }; timers.push(t); return t; };
  global.clearInterval = t => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  let h;
  try { h = fake.start({ settings: { 'chatRibbon.projectsDir': root, 'chatRibbon.waitingAlert': false }, chatTab: false }); }
  finally { global.setInterval = realSet; global.clearInterval = realClear; }
  const runTimers = async () => { for (const t of timers.slice()) t.f(); await tick(); await tick(); };

  const rail = h.open('chatRibbon.promptRail', { ready: false });      // the Ribbon is open; the waiting view is never resolved
  ok('setup: waitingAlert is off and the waiting view was never resolved', h.vscode.workspace.getConfiguration('chatRibbon').get('waitingAlert') === false && !h.providers.get('chatRibbon.waiting').view);
  await tick();
  ok('no chat waiting: chatRibbon.hasWaiting is false', h.log.contexts['chatRibbon.hasWaiting'] === false, String(h.log.contexts['chatRibbon.hasWaiting']));
  ok('no chat waiting: the Ribbon title says waiting 0', /waiting 0/.test(rail.description || ''), rail.description);

  // a live session whose transcript ends with an assistant question
  const now = Date.now();
  fs.writeFileSync(path.join(root, 'proj', sid + '.jsonl'), [
    { type: 'user', timestamp: iso(now - 2e5), cwd: '/home/you/app', message: { role: 'user', content: 'go' } },
    { type: 'assistant', timestamp: iso(now - 1e5), cwd: '/home/you/app', message: { role: 'assistant', content: [{ type: 'text', text: 'Should I go on?' }] } },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(sessions, process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: sid, cwd: '/home/you/app', status: 'idle', updatedAt: now }));

  await runTimers();
  const sets = h.log.commands.filter(c => c.id === 'setContext' && c.args[0] === 'chatRibbon.hasWaiting').map(c => c.args[1]);
  ok('a running chat starts waiting: setContext(chatRibbon.hasWaiting, true) was recorded', sets.includes(true), JSON.stringify(sets));
  ok('the Ribbon title now says waiting 1', /waiting 1/.test(rail.description || ''), rail.description);
  ok('no view was resolved and nothing was clicked', !h.providers.get('chatRibbon.waiting').view && h.log.info.length === 0);

  global.clearInterval = t => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); };
  try { h.dispose(); } finally { global.clearInterval = realClear; }
  ok('dispose leaves no timer of the extension running', timers.length === 0, timers.map(t => t.ms + ' ' + String(t.f).slice(0, 70).replace(/\s+/g, ' ')).join(' / '));
  try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* a watcher may hold it */ }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
