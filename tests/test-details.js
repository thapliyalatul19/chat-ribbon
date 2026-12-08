// Feature 4 (host part): per-prompt details from transcript records. Invented records only.
// RED arm: a collector that does not read the tool result (so every Write looks like an edit and failed edits are listed) must fail.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const rail = require('../lib/rail');
const details = require('../lib/details');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const T = (m, s) => `2026-03-02T10:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}Z`;
const U = (t, text) => ({ type: 'user', timestamp: t, message: { role: 'user', content: text } });
const A = (t, content, extra) => ({ type: 'assistant', timestamp: t, message: { role: 'assistant', content, stop_reason: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' }, ...(extra || {}) });
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const res = (t, id, type, isErr) => ({ type: 'user', timestamp: t, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', is_error: !!isErr }] }, toolUseResult: { type } });
const txt = s => ({ type: 'text', text: s });
const WS = 'C:\\Work\\demo-project';

const recs = [
  U(T(0, 0), 'fix the login page'),
  A(T(0, 5), [use('r1', 'Read', { file_path: WS + '\\src\\login.js' }), use('r2', 'Read', { file_path: WS + '\\src\\app.js' })]),
  res(T(0, 6), 'r1', 'text'), res(T(0, 7), 'r2', 'text'),
  A(T(1, 0), [use('e1', 'Edit', { file_path: WS + '\\src\\login.js' })]), res(T(1, 1), 'e1', 'update'),
  A(T(1, 30), [use('w1', 'Write', { file_path: WS + '\\docs\\NEW.md' })]), res(T(1, 31), 'w1', 'create'),
  A(T(1, 40), [use('w2', 'Write', { file_path: 'C:\\Other\\notes.txt' })]), res(T(1, 41), 'w2', 'create'),
  A(T(1, 50), [use('e2', 'Edit', { file_path: WS + '\\src\\broken.js' })]), res(T(1, 51), 'e2', 'update', true),
  A(T(3, 12), [txt('Done. The login page now checks the password.')]),
  U(T(4, 0), 'add a footer'),
  A(T(4, 20), [txt('Added.\n\nWhich colour do you want for the footer text?')]),
  U(T(5, 0), 'blue'),
  A(T(5, 4), [use('b1', 'Bash', { command: 'ls' })]), res(T(5, 5), 'b1', 'text'),
  U(T(5, 9), '[Request interrupted by user]'),
  U(T(6, 0), 'try again'),
  A(T(6, 3), [txt('API Error: overloaded')], { isApiErrorMessage: true }),
  U(T(7, 0), 'one more'),
  A(T(7, 2), [use('e3', 'Edit', { file_path: '/home/dev/proj/lib/x.js' })]), res(T(7, 3), 'e3', 'update'),
  A(T(7, 5), [use('b2', 'Bash', { command: 'make' })]),
];
const parsed = rail.parseLines(recs.map(r => JSON.stringify(r)));
const P = parsed.prompts;
ok('five prompts parsed (the interrupt marker is not a prompt)', P.length === 5, String(P.length));
const d0 = P[0].details;
ok('duration = first to last timestamp of the turn (3 min 12 s)', d0.last - d0.first === 192000, String(d0.last - d0.first));
ok('tool counts: Read 2, Edit 2, Write 2', ['Edit:2', 'Read:2', 'Write:2'].join() === d0.tools.map(t => t.join(':')).join(), JSON.stringify(d0.tools));
const present = details.present(P, { folders: [WS, '/home/dev/proj'], now: Date.parse(T(7, 30)), mtimes: { undefined: Date.parse(T(7, 20)) } });
const f0 = present[0].details.files.map(f => f.op + ':' + f.path);
ok('files: relative inside the workspace, file name only outside it, created vs edited', JSON.stringify(f0) === JSON.stringify(['edited:src/login.js', 'created:docs/NEW.md', 'created:notes.txt']), JSON.stringify(f0));
ok('a failed edit (tool result is an error) is not listed', !f0.some(x => x.includes('broken')));
ok('end states: answered / question / interrupted / error / running', JSON.stringify(present.map(p => p.details && p.details.end)) === JSON.stringify(['answered', 'question', 'interrupted', 'error', 'running']), JSON.stringify(present.map(p => p.details && p.details.end)));
const stale = details.present(P, { folders: [WS], now: Date.parse(T(7, 30)) + 3600000, mtimes: { undefined: Date.parse(T(7, 20)) } });
ok('the newest turn stops being "running" once the file is old', stale[4].details.end === 'interrupted', stale[4].details.end);
ok('POSIX path inside its workspace is relative', present[4].details.files[0].path === 'lib/x.js', present[4].details.files[0].path);
ok('Windows paths compare without case and with either slash', details.relativize('c:/WORK/Demo-Project/a/b.js', [WS]) === 'a/b.js' && details.relativize('C:\\Work\\demo-projectX\\a.js', [WS]) === 'a.js');
ok('sidechain (sub-agent) records are not counted', (() => {
  const r = rail.parseLines([U(T(0, 0), 'x'), { ...A(T(0, 1), [use('s1', 'Edit', { file_path: WS + '\\z.js' })]), isSidechain: true }].map(x => JSON.stringify(x)));
  return !r.prompts[0].details || r.prompts[0].details.tools.length === 0;
})());
ok('present() leaves the parsed prompts unchanged', P[0].details.files[0].path === WS + '\\src\\login.js');
ok('a transcript with no timestamps gives an unknown duration, not a crash', (() => {
  const r = rail.parseLines([JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } })]);
  return details.present(r.prompts, {})[0].details.durationMs === null;
})());

// RED arm: a collector that ignores tool results lists the failed edit and calls every Write "wrote".
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'details.js'), 'utf8');
const target = 'if (b.is_error) continue;';
ok('mutant target present (the mutant can differ)', src.includes(target));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'det-'));
fs.writeFileSync(path.join(dir, 'details.js'), src.replace(target, ''));
const m = require(path.join(dir, 'details.js'));
const col = m.createCollector(); const pp = { index: 0 };
recs.slice(0, 13).forEach(r => col.onRecord(r, pp)); col.finish([pp]);
ok('RED arm: a collector that ignores failed tool results lists the failed edit', pp.details.files.some(f => f.path.includes('broken')) === true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
