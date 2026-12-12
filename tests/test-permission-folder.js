// Chats waiting on you with a permission-wait folder: a stopped tool call is listed only when a live wait file says so.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const W = require('../lib/waiting');
const { WaitingView } = require('../lib/waiting-host');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const NOW = Date.parse('2026-03-02T12:00:00Z'), WROTE = NOW - 60000;
const iso = ms => new Date(ms).toISOString();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-'));
const root = path.join(tmp, 'projects'), sessionsDir = path.join(tmp, 'sessions'), folder = path.join(tmp, 'waits');
for (const d of [path.join(root, 'C--Work-app'), sessionsDir, folder]) fs.mkdirSync(d, { recursive: true });
const ID = 'aaaa1111-0000-4000-8000-000000000001';
const transcript = path.join(root, 'C--Work-app', ID + '.jsonl'), waitFile = path.join(folder, ID + '.json');
fs.writeFileSync(path.join(sessionsDir, '1.json'), JSON.stringify({ sessionId: ID, pid: 1 }));

const user = content => ({ type: 'user', timestamp: iso(WROTE), message: { role: 'user', content } });
const reply = content => ({ type: 'assistant', timestamp: iso(WROTE), message: { role: 'assistant', content } });
const call = reply([{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'make all' } }]);
const chat = (...recs) => { fs.writeFileSync(transcript, recs.map(r => JSON.stringify(r)).join('\n') + '\n'); fs.utimesSync(transcript, new Date(WROTE), new Date(WROTE)); };
const wait = over => fs.writeFileSync(waitFile, JSON.stringify({ session_id: ID, state: 'awaiting-permission', at: iso(WROTE + 1000), message: 'Permission needed for Bash', ...over }));
const noWait = () => fs.rmSync(waitFile, { recursive: true, force: true });
const scan = over => new W.Scanner({ root, sessionsDir, pidAlive: () => true, now: () => NOW, permissionWaitFolder: folder, ...over }).scan(true);

chat(user('go'), call);
noWait();
ok('setting empty: the 15 s guess is unchanged', scan({ permissionWaitFolder: '' }).map(r => r.kind + (r.confirmed ? ' confirmed' : '')).join() === 'permission');
ok('no wait file: not listed (it is a tool running)', scan().length === 0);
wait();
let rows = scan();
ok('live file: listed as permission with its message, waiting since "at"', rows.length === 1 && rows[0].kind === 'permission' && rows[0].confirmed === true && rows[0].message === 'Permission needed for Bash' && rows[0].since === WROTE + 1000, JSON.stringify(rows));
ok('live file: no 15 s wait', scan({ now: () => WROTE + 1000 }).length === 1);
wait({ at: iso(WROTE) });
ok('"at" equal to the last write: listed', scan().length === 1);
wait({ at: iso(WROTE - 1000) });
ok('file older than the last write of the transcript: not listed', scan().length === 0);
wait({ state: 'idle' });
ok('another state: not listed', scan().length === 0);
let threw = false, n = -1;
for (const bad of ['{"state":', 'null', '[]', '', 'x'.repeat(70000)]) {
  fs.writeFileSync(waitFile, bad);
  try { n = scan().length; } catch { threw = true; }
  ok('broken file (' + (bad.length > 20 ? 'too large' : JSON.stringify(bad)) + '): not listed, no throw', !threw && n === 0);
}
noWait(); fs.mkdirSync(waitFile);
ok('a folder where the file should be: not listed', scan().length === 0);
noWait(); wait();
ok('a chat that is not running is never listed', scan({ pidAlive: () => false }).length === 0);
chat(user('go'), call, user([{ type: 'tool_result', tool_use_id: 't1', content: 'done' }]), reply([{ type: 'text', text: 'Finished.' }]));
ok('a finished chat is never listed', scan().length === 0);

// The view: the setting is your own value only; the message reaches the tooltip.
chat(user('go'), call);
const view = info => new WaitingView({ vscode: { workspace: { getConfiguration: () => ({ get: () => undefined, inspect: k => (k === 'permissionWaitFolder' ? info : undefined) }) } }, projectsRoot: () => root, log: () => {} });
ok("a folder's settings do not choose the wait folder", view({ workspaceValue: folder }).permissionFolder() === '');
const v = view({ globalValue: folder });
ok('your own setting reaches the scanner', v.getScanner().o.permissionWaitFolder === folder);
const shown = v.present(scan(), NOW)[0];
ok('the row carries the confirmed mark and the message in its tooltip text', shown.confirmed === true && shown.full === 'Bash: make all\nPermission needed for Bash', JSON.stringify(shown));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
