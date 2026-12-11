// Chats waiting on you, live chats only: the list is built from the chats whose Claude Code process runs now
// (sessions/<pid>.json), with a 24 h fallback; answered chats are hidden; old rows carry an age label; onCount reports the row count.
// Fake session files and fake transcripts in a temp folder; "is this process alive" is injected, no real process is used.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const W = require('../lib/waiting');
const { WaitingView } = require('../lib/waiting-host');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const NOW = Date.parse('2026-03-02T12:00:00Z');
const iso = ms => new Date(ms).toISOString();
const id = n => `0000000${n}-0000-4000-8000-000000000000`.slice(-36);
const waitingRecs = (ms, q) => [
  { type: 'user', timestamp: iso(ms - 1e5), cwd: '/home/you/app', message: { role: 'user', content: 'go' } },
  { type: 'assistant', timestamp: iso(ms), cwd: '/home/you/app', message: { role: 'assistant', content: [{ type: 'text', text: q }] } },
];
function world(name) {                         // claude folder = base; base/projects = projects folder; base/sessions = session files
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-' + name + '-'));
  const root = path.join(base, 'projects'); fs.mkdirSync(path.join(root, 'proj'), { recursive: true });
  return {
    base, root, sessions: path.join(base, 'sessions'),
    chat(n, ms, q) { const f = path.join(root, 'proj', id(n) + '.jsonl'); fs.writeFileSync(f, waitingRecs(ms, q || 'Should I go on?').map(r => JSON.stringify(r)).join('\n') + '\n'); const d = new Date(ms); fs.utimesSync(f, d, d); return f; },
    session(pid, n, raw) { fs.mkdirSync(this.sessions, { recursive: true }); fs.writeFileSync(path.join(this.sessions, pid + '.json'), raw !== undefined ? raw : JSON.stringify({ pid, sessionId: id(n), cwd: '/home/you/app', status: 'idle', updatedAt: NOW })); },
  };
}
const alive = set => pid => set.has(pid);
const mk = (w, o) => new W.Scanner({ root: w.root, now: () => NOW, minIntervalMs: 0, ...o });

// ---- live chats only ----
let w = world('live');
for (let n = 1; n <= 7; n++) w.chat(n, NOW - n * 6e5);          // 7 transcripts, all waiting, all within 24 h
w.chat(8, NOW - 5 * 864e5);                                      // an old one
w.session(101, 1); w.session(102, 2);
let rows = mk(w, { pidAlive: alive(new Set([101, 102])) }).scan(true);
ok('2 live sessions + 5 other transcripts: only the 2 live chats appear', rows.length === 2 && rows.every(r => r.id === id(1) || r.id === id(2)), JSON.stringify(rows.map(r => r.id)));
let sc = mk(w, { pidAlive: alive(new Set([101, 102])) }); sc.scan(true);
ok('only the live transcripts are read (2 reads, none for the other 6 files)', sc.stats.reads === 2 && sc.stats.files === 2, sc.stats.reads + ' reads, ' + sc.stats.files + ' files');

w = world('dead');
w.chat(1, NOW - 6e5); w.chat(2, NOW - 7e5); w.session(201, 1); w.session(202, 2);
rows = mk(w, { pidAlive: alive(new Set([201])) }).scan(true);
ok('a session file whose process is gone is not listed', rows.length === 1 && rows[0].id === id(1), JSON.stringify(rows.map(r => r.id)));
rows = mk(w, { pidAlive: alive(new Set()) }).scan(true);
ok('all processes gone: nothing is listed (not the fallback)', rows.length === 0);

w = world('nofolder');
w.chat(1, NOW - 6e5); w.chat(2, NOW - 3 * 864e5);
sc = mk(w); rows = sc.scan(true);
ok('sessions folder missing: fallback lists only the chat written within 24 h', rows.length === 1 && rows[0].id === id(1), JSON.stringify(rows.map(r => r.id)));
ok('fallback: the footer count covers only the files this scan meant to read', sc.incomplete === 0, String(sc.incomplete));

w = world('corrupt');
w.chat(1, NOW - 6e5); w.chat(2, NOW - 7e5);
w.session(301, 1); w.session(302, 2, '{ this is not json'); w.session(303, 2, JSON.stringify({ pid: 'x', sessionId: id(2) }));
rows = mk(w, { pidAlive: alive(new Set([301, 302, 303])) }).scan(true);
ok('a corrupt session file next to a good one: the good one still counts, no throw', rows.length === 1 && rows[0].id === id(1), JSON.stringify(rows.map(r => r.id)));

w = world('allbad');
w.chat(1, NOW - 6e5); w.chat(2, NOW - 3 * 864e5); w.session(401, 1, 'garbage'); w.session(402, 2, '[]');
rows = mk(w, { pidAlive: alive(new Set([401, 402])) }).scan(true);
ok('no parsable session file: fallback (24 h), never an empty list because of a parse error', rows.length === 1 && rows[0].id === id(1), JSON.stringify(rows.map(r => r.id)));

w = world('count');
for (let n = 1; n <= 8; n++) w.chat(n, NOW - n * 6e5);
w.session(501, 1); w.session(502, 2);
sc = mk(w, { pidAlive: alive(new Set([501, 502])), scanFilesMax: 1 }); sc.scan(true);
ok('"not fully checked" counts only the live transcripts this scan meant to read (1 of 2, not 7 of 8)', sc.incomplete === 1, String(sc.incomplete));

// ---- answered chats and the age label (host) ----
function view(w, deps) {
  const posted = [];
  const vscode = { workspace: { getConfiguration: () => ({ get: () => undefined, inspect: () => ({}) }) }, window: {}, env: {}, extensions: {}, Uri: { parse: s => s, joinPath: (b, ...p) => p.join('/') } };
  const v = new WaitingView({ vscode, extensionUri: 'x', projectsRoot: () => w.root, log: () => {}, ...deps });
  v.getScanner().o.now = () => NOW; v.scanner.o.pidAlive = deps.pidAlive || (() => true);
  v.view = { visible: true, webview: { postMessage: m => posted.push(m) } };
  return { v, posted };
}
const realNow = Date.now; Date.now = () => NOW;
try {
  w = world('answer');
  w.chat(1, NOW - 6e5); w.chat(2, NOW - 7e5); w.chat(3, NOW - 8e5);
  w.session(601, 1); w.session(602, 2); w.session(603, 3);
  let { v } = view(w, {});
  v.refresh(true);
  ok('no answeredChats dep: nothing changes (3 rows)', v.rows.length === 3);
  ({ v } = view(w, { answeredChats: () => [{ chat: id(1), at: NOW - 1e5 }] }));
  v.refresh(true);
  ok('a chat answered after it began waiting is hidden', v.rows.length === 2 && !v.rows.some(r => r.id === id(1)), JSON.stringify(v.rows.map(r => r.id)));
  ({ v } = view(w, { answeredChats: () => [{ chat: id(2), at: NOW - 9e5 }] }));
  v.refresh(true);
  ok('an answer older than the chat\'s current question does not hide it', v.rows.length === 3);
  ({ v } = view(w, { answeredChats: () => [{ chat: id(3), at: NOW - 8e5 }] }));
  v.refresh(true);
  ok('an answer at exactly the time the chat began waiting hides it', v.rows.length === 2 && !v.rows.some(r => r.id === id(3)));
  ({ v } = view(w, { answeredChats: () => { throw new Error('boom'); } }));
  v.refresh(true);
  ok('an answeredChats that throws changes nothing', v.rows.length === 3);

  // age label
  w = world('age');
  w.chat(1, NOW - 6e5); w.chat(2, NOW - 2 * 864e5 - 6e5);
  w.session(701, 1); w.session(702, 2);
  ({ v } = view(w, {}));
  const shown = v.present(v.getScanner().scan(true), NOW);
  const young = shown.find(r => r.id === id(1)), old = shown.find(r => r.id === id(2));
  ok('a row older than 24 h carries the label "waiting 2 d" and the old flag', old && old.old === true && old.ageLabel === 'waiting 2 d', JSON.stringify(old));
  ok('a row under 24 h has no age label', young && young.old === false && young.ageLabel === '');

  // count callback with no view ever resolved; the timer must not keep the test alive
  w = world('count2');
  w.chat(1, NOW - 6e5); w.chat(2, NOW - 7e5); w.session(801, 1); w.session(802, 2);
  const counts = [];
  const vscode = { workspace: { getConfiguration: () => ({ get: () => undefined, inspect: () => ({}) }) }, window: {}, env: {}, extensions: {}, Uri: {} };
  const cv = new WaitingView({ vscode, extensionUri: 'x', projectsRoot: () => w.root, log: () => {}, onCount: n => counts.push(n), answeredChats: () => [{ chat: id(2), at: NOW }] });
  ok('onCount is called by the timer-driven scan when no view was ever resolved (answered chat not counted)', counts.length >= 1 && counts[0] <= 2 && cv.view === null && cv.timer !== null, JSON.stringify(counts));
  cv.getScanner().o.now = () => NOW; cv.scanner.o.pidAlive = () => true;
  cv.refresh(true);
  ok('after a scan onCount gets the number of rows shown', counts[counts.length - 1] === 1, JSON.stringify(counts));
  cv.stop();
  ok('stop() clears the timer', cv.timer === null);
  ok('a view without onCount still works (as before)', (() => { const x = view(w, {}); x.v.refresh(true); return x.v.rows.length === 2 && x.v.timer === null; })());
} finally { Date.now = realNow; }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
