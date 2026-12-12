// Chats waiting on you: a running chat that stopped on a tool call with no result (possibly a permission prompt) is listed
// with the tool and one line of what it wants to run, and leaves the list when the result arrives.
// Rule in use: the FALLBACK rule (the transcript cannot tell a permission wait from a long tool run), so a row says "may be".
// Case (e), "a long run the rule says is not a permission wait", has no counterpart under the fallback rule: skipped on purpose.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const W = require('../lib/waiting');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const NOW = Date.parse('2026-03-02T12:00:00Z');
const iso = ms => new Date(ms).toISOString();
const id = n => `0000000${n}-0000-4000-8000-000000000000`.slice(-36);
const user = (ms, text) => ({ type: 'user', timestamp: iso(ms), cwd: '/home/you/app', message: { role: 'user', content: text } });
const tool = (ms, tid, name, input) => ({ type: 'assistant', timestamp: iso(ms), cwd: '/home/you/app', message: { role: 'assistant', content: [{ type: 'tool_use', id: tid, name, input }] } });
const result = (ms, tid) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: 'done' }] } });

function world(name) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-' + name + '-'));
  const root = path.join(base, 'projects'); fs.mkdirSync(path.join(root, 'proj'), { recursive: true });
  return {
    base, root, sessions: path.join(base, 'sessions'),
    write(n, recs, ms) { const f = path.join(root, 'proj', id(n) + '.jsonl'); fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n') + '\n'); const d = new Date(ms); fs.utimesSync(f, d, d); return f; },
    append(f, rec, ms) { fs.appendFileSync(f, JSON.stringify(rec) + '\n'); const d = new Date(ms); fs.utimesSync(f, d, d); },
    session(pid, n) { fs.mkdirSync(this.sessions, { recursive: true }); fs.writeFileSync(path.join(this.sessions, pid + '.json'), JSON.stringify({ pid, sessionId: id(n), cwd: '/home/you/app', status: 'busy', updatedAt: NOW })); },
  };
}
const mk = (w, o) => new W.Scanner({ root: w.root, now: () => NOW, minIntervalMs: 0, pidAlive: () => true, ...o });

// (a) pending tool_use past the threshold in a running chat -> listed, with tool, argument and wait
let w = world('a');
w.session(11, 1);
const fa = w.write(1, [user(NOW - 9e5, 'go'), tool(NOW - 60000, 't1', 'Bash', { command: 'rm -rf build\nsecond line' })], NOW - 60000);
const sc = mk(w);
let rows = sc.scan(true);
ok('(a) a running chat stopped on a tool call for 60 s is listed', rows.length === 1 && rows[0].kind === 'permission', JSON.stringify(rows));
ok('(a) the row names the tool and one line of what it wants to run', rows[0].question === 'Bash: rm -rf build', rows[0] && rows[0].question);
ok('(a) the row knows how long it waited', rows[0].since === NOW - 60000 && W.waitedText(rows[0].since, NOW) === '1 min');
// (b) a tool_result is appended -> gone at the next refresh
w.append(fa, result(NOW - 1000, 't1'), NOW - 1000);
rows = sc.scan(true);
ok('(b) after the result line is appended the chat leaves the list', rows.length === 0, JSON.stringify(rows));

// (c) younger than the threshold -> not listed
w = world('c'); w.session(12, 1);
w.write(1, [user(NOW - 9e5, 'go'), tool(NOW - 5000, 't1', 'Bash', { command: 'ls' })], NOW - 5000);
ok('(c) a tool call 5 s old is not listed', mk(w).scan(true).length === 0);
ok('(c) the same call is listed once the threshold has passed', mk(w, { now: () => NOW + 11000 }).scan(true).length === 1);

// (d) chat not running now -> not listed (sessions folder exists, no live process / no session file)
w = world('d'); w.session(13, 1);
w.write(1, [user(NOW - 9e5, 'go'), tool(NOW - 60000, 't1', 'Bash', { command: 'ls' })], NOW - 60000);
ok('(d) a chat whose process is gone is not listed', mk(w, { pidAlive: () => false }).scan(true).length === 0);
w = world('d2');
w.write(1, [user(NOW - 9e5, 'go'), tool(NOW - 60000, 't1', 'Bash', { command: 'ls' })], NOW - 60000);
ok('(d) sessions folder missing: running chats cannot be told, nothing is listed', mk(w).scan(true).length === 0);

// (e) skipped: the fallback rule has no "long run that is not a permission wait" case (see header)

// (f) argument: first line, at most 80 characters, per tool
const arg = (name, input) => W.toolArgument(name, input);
ok('(f) a long Bash command is cut to 80 characters', arg('Bash', { command: 'x'.repeat(200) }).length === 80);
ok('(f) a multi-line argument keeps only its first line', arg('Bash', { command: '\n  echo one\necho two' }) === 'echo one');
ok('(f) Edit and Write show the file path', arg('Edit', { file_path: '/home/you/app/a.js', old_string: 'q', new_string: 'z' }) === '/home/you/app/a.js' && arg('Write', { file_path: '/x/y.txt', content: 'zz' }) === '/x/y.txt');
ok('(f) another tool shows its first string field', arg('Fetch', { limit: 3, url: 'https://example.invalid/page' }) === 'https://example.invalid/page');
ok('(f) a control character never reaches the row', !/[\u0000-\u001f]/.test(arg('Bash', { command: 'a\u0007b\tc' })));
ok('(f) no arguments gives an empty text and the row is just the tool name', arg('Foo', {}) === '' && arg('Foo', null) === '');

// extra: a menu question is not a permission row; a parallel call with one result left still shows; prose after the tool ends it
w = world('x'); w.session(14, 1);
w.write(1, [user(NOW - 9e5, 'go'), { type: 'assistant', timestamp: iso(NOW - 60000), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { questions: [{ question: 'Which?' }] } }] } }], NOW - 60000);
rows = mk(w).scan(true);
ok('a menu question stays a menu question (kind ask), not a permission row', rows.length === 1 && rows[0].kind === 'ask');
w = world('y'); w.session(15, 1);
w.write(1, [user(NOW - 9e5, 'go'), { type: 'assistant', timestamp: iso(NOW - 60000), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'Read', input: { file_path: '/p/a' } }, { type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'make' } }] } }, result(NOW - 59000, 'a')], NOW - 59000);
rows = mk(w).scan(true);
ok('two calls at once, one answered: the one still open is listed', rows.length === 1 && rows[0].question === 'Bash: make', JSON.stringify(rows));
w = world('z'); w.session(16, 1);
w.write(1, [user(NOW - 9e5, 'go'), tool(NOW - 60000, 't', 'Bash', { command: 'ls' }), result(NOW - 59000, 't'), { type: 'assistant', timestamp: iso(NOW - 58000), message: { role: 'assistant', content: [{ type: 'text', text: 'All done.' }] } }], NOW - 58000);
ok('a finished chat with a tool call earlier in it is not listed', mk(w).scan(true).length === 0);

// the page and the alert know the new kind
const page = fs.readFileSync(path.join(__dirname, '..', 'media', 'waiting.js'), 'utf8');
ok('the page labels the row "May be waiting for permission" and says it may be a long tool run', /May be waiting for permission/.test(page) && /long tool/.test(page));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
