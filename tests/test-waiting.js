// Feature 3: Chats waiting on you. The analyser, the scanner on a temp tree of invented transcripts (200 of them for the
// timing), the cache, the half-written last line, a huge file, /clear, sub-agent files, the optional alert, and opening a chat.
// RED arms: an analyser that ignores the user turn after the question; an alert that fires with the setting off.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const W = require('../lib/waiting');
const { WaitingView } = require('../lib/waiting-host');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const iso = ms => new Date(ms).toISOString();
const NOW = Date.parse('2026-03-02T12:00:00Z');
const U = (ms, text, cwd) => ({ type: 'user', timestamp: iso(ms), cwd, message: { role: 'user', content: text } });
const A = (ms, content, cwd) => ({ type: 'assistant', timestamp: iso(ms), cwd, message: { role: 'assistant', content } });
const txt = s => ({ type: 'text', text: s });
const ask = (id, q) => ({ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question: q, header: 'h', options: [{ label: 'Yes' }, { label: 'No' }] }] } });
const toolRes = (ms, id) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'Yes' }] } });

// ---- analyser ----
const CWD = 'C:\\Work\\invented-app';
let a = W.analyze([U(NOW - 9e5, 'go', CWD), A(NOW - 6e5, [txt('Done.\n\nShould I also update the docs?')], CWD)]);
ok('a reply that ends in a question = waiting', a.waiting && a.kind === 'prose' && a.question === 'Should I also update the docs?', JSON.stringify(a));
a = W.analyze([U(NOW - 9e5, 'go'), A(NOW - 6e5, [txt('Should I also update the docs?')]), U(NOW - 3e5, 'yes')]);
ok('a user turn after the question = not waiting', a.waiting === false);
a = W.analyze([U(NOW - 9e5, 'go'), A(NOW - 6e5, [txt('All done.')])]);
ok('a reply with no question = not waiting', a.waiting === false);
a = W.analyze([U(1, 'go'), A(2, [txt('What do you think?\n\nI will carry on now.')])]);
ok('a question in the middle of the reply is not the final line = not waiting', a.waiting === false);
a = W.analyze([U(1, 'go'), A(2, [txt('Example:\n```\nwhy?\n```')])]);
ok('a question mark inside a code fence does not count', a.waiting === false);
a = W.analyze([U(1, 'go'), A(2, [txt('Ready.\n\n**Which one do you want?**')])]);
ok('bold markers around the question are fine', a.waiting && a.question === 'Which one do you want?', a.question);
a = W.analyze([U(1, 'go'), A(2, [ask('q1', 'Which database?\nSecond line')])]);
ok('a menu question with no answer = waiting', a.waiting && a.kind === 'ask' && a.question.startsWith('Which database?'));
a = W.analyze([U(1, 'go'), A(2, [ask('q1', 'Which database?')]), toolRes(3, 'q1')]);
ok('a menu question that was answered = not waiting', a.waiting === false);
a = W.analyze([U(1, 'go'), A(2, [txt('Should I go on?'), { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls' } }])]);
ok('a tool call after the question text means the chat is still working = not waiting', a.waiting === false);
a = W.analyze([{ ...U(1, 'go'), isSidechain: true }, { ...A(2, [txt('Shall I?')]), isSidechain: true }]);
ok('sub-agent (sidechain) records are ignored', a.waiting === false);
a = W.analyze([U(1, 'go'), A(2, [txt('Shall I?')]), { type: 'user', timestamp: iso(3), message: { role: 'user', content: '<task-notification>done</task-notification>' } }]);
ok('a system notice is not a user turn: the chat still waits', a.waiting === true);

// RED arm: an analyser that does not look at what came after the question
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'waiting.js'), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wait-'));
const t1 = "kind = 'user'; continue;";
ok('mutant target present (waiting.js)', src.includes(t1));
fs.copyFileSync(path.join(__dirname, '..', 'lib', 'safefs.js'), path.join(tmp, 'safefs.js'));
fs.writeFileSync(path.join(tmp, 'waiting.js'), src.replace(t1, 'continue;'));
const Wm = require(path.join(tmp, 'waiting.js'));
ok('RED arm: an analyser that ignores the user turn after a question still reports "waiting" (the not-waiting check fails)',
  Wm.analyze([U(1, 'go'), A(2, [txt('Should I go on?')]), U(3, 'yes')]).waiting === true);

// ---- scanner on a temp tree ----
const root = path.join(tmp, 'projects');
const writeChat = (proj, id, recs, mtimeMs) => {
  const dir = path.join(root, proj); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, id + '.jsonl'); fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n') + '\n');
  if (mtimeMs) { const d = new Date(mtimeMs); fs.utimesSync(f, d, d); }
  return f;
};
const mk = (o) => new W.Scanner({ root, now: () => NOW, minIntervalMs: 10000, ...o });

writeChat('C--Work-invented-app', 'aaaa1111-0000-4000-8000-000000000001', [U(NOW - 9e5, 'go', CWD), A(NOW - 6e5, [txt('Should I update the docs?')], CWD)], NOW - 6e5);
writeChat('-home-you-posix-proj', 'bbbb2222-0000-4000-8000-000000000002', [U(NOW - 4e6, 'go', '/home/you/posix-proj'), A(NOW - 3.6e6, [ask('q9', 'Which port?')], '/home/you/posix-proj')], NOW - 3.6e6);
writeChat('C--Work-invented-app', 'cccc3333-0000-4000-8000-000000000003', [U(NOW - 9e5, 'go', CWD), A(NOW - 8e5, [txt('Finished.')], CWD)], NOW - 8e5);
writeChat('C--Work-invented-app', 'agent-dddd', [U(NOW - 9e5, 'go', CWD), A(NOW - 8e5, [txt('Shall I?')], CWD)], NOW - 8e5);
writeChat('C--Work-old', 'eeee5555-0000-4000-8000-000000000005', [U(NOW - 40 * 864e5, 'go'), A(NOW - 40 * 864e5, [txt('Old question?')])], NOW - 40 * 864e5);
let sc = mk(); let rows = sc.scan(true);
ok('lists exactly the two waiting chats (not the finished one, the sub-agent file or the 40-day-old one)', rows.length === 2, JSON.stringify(rows.map(r => r.id)));
ok('longest wait first; each row has project folder, question and the time it started waiting', rows[0].project === 'posix-proj' && rows[1].project === 'invented-app' && rows[1].since === NOW - 6e5 && rows[0].question === 'Which port?', JSON.stringify(rows.map(r => [r.project, r.question])));
ok('waited text', W.waitedText(NOW - 6e5, NOW) === '10 min' && W.waitedText(NOW - 3.6e6, NOW) === '1 h' && W.waitedText(NOW, NOW) === 'just now' && W.waitedText(NOW - 3 * 864e5, NOW) === '3 d');
ok('resume command is only the claude command with the session id (no folder, no shell syntax)', W.resumeCommand(rows[1]) === 'claude --resume ' + rows[1].id && W.resumeCommand(rows[0]) === 'claude --resume ' + rows[0].id && !/cd |&&/.test(W.resumeCommand(rows[1])), W.resumeCommand(rows[1]));
const reads1 = sc.stats.reads; sc.scan(true);
ok('a file that did not change (size + mtime) is not read again', sc.stats.reads === reads1, sc.stats.reads + ' vs ' + reads1);
const ret = sc.scan(false);
ok('a second scan within 10 s returns the last result without listing files', ret === sc.last);
const f1 = path.join(root, 'C--Work-invented-app', 'aaaa1111-0000-4000-8000-000000000001.jsonl');
fs.appendFileSync(f1, JSON.stringify(U(NOW - 1e5, 'yes please', CWD)) + '\n'); fs.utimesSync(f1, new Date(NOW - 1e5), new Date(NOW - 1e5));
rows = sc.scan(true);
ok('after you answer, the chat leaves the list', rows.length === 1 && rows[0].project === 'posix-proj');
// half-written last line
const f6 = writeChat('C--Work-half', 'ffff6666-0000-4000-8000-000000000006', [U(NOW - 9e5, 'go', 'C:\\Work\\half'), A(NOW - 8e5, [txt('Should I proceed?')], 'C:\\Work\\half')], NOW - 8e5);
fs.appendFileSync(f6, '{"type":"assistant","timestamp":"2026-03-02T11:5'); fs.utimesSync(f6, new Date(NOW - 8e5), new Date(NOW - 8e5));
rows = mk().scan(true);
ok('a half-written last line is skipped, the question before it still counts', rows.some(r => r.project === 'half'));
// huge file: the question is at the end, 6 MB before it
const big = path.join(root, 'C--Work-big'); fs.mkdirSync(big, { recursive: true });
const bigF = path.join(big, 'a1b2c3d4-0000-4000-8000-000000000007.jsonl');
const filler = JSON.stringify(A(NOW - 2e6, [txt('x'.repeat(2000))], 'C:\\Work\\big')) + '\n';
const fd = fs.openSync(bigF, 'w'); for (let i = 0; i < 3000; i++) fs.writeSync(fd, filler);
fs.writeSync(fd, JSON.stringify(U(NOW - 9e5, 'go', 'C:\\Work\\big')) + '\n' + JSON.stringify(A(NOW - 8e5, [txt('Is this the one?')], 'C:\\Work\\big')) + '\n'); fs.closeSync(fd);
fs.utimesSync(bigF, new Date(NOW - 8e5), new Date(NOW - 8e5));
const scBig = mk({ maxAgeDays: 14 }); rows = scBig.scan(true);
ok('a 6 MB transcript is answered from its tail only (at most 300 KB read)', rows.some(r => r.project === 'big') && scBig.stats.bytes <= 300 * 1024 + 200 * 1024 /* the other small files */, 'read ' + scBig.stats.bytes + ' bytes of ' + fs.statSync(bigF).size);
// /clear moves the chat on
writeChat('C--Work-cleared', '11110000-0000-4000-8000-000000000008', [U(NOW - 9e5, 'go', 'C:\\Work\\cleared'), A(NOW - 8e5, [txt('Shall I continue?')], 'C:\\Work\\cleared')], NOW - 8e5);
writeChat('C--Work-cleared', '22220000-0000-4000-8000-000000000009', [{ type: 'user', timestamp: iso(NOW - 7e5), cwd: 'C:\\Work\\cleared', message: { role: 'user', content: '<command-name>/clear</command-name> <command-args></command-args>' } }, A(NOW - 6.9e5, [txt('Cleared.')])], NOW - 6.9e5);
rows = mk().scan(true);
ok('a chat that was cleared (a newer transcript starts with /clear right after it) is not listed', !rows.some(r => r.project === 'cleared'));

// ---- 200 synthetic transcripts ----
const root200 = path.join(tmp, 'p200');
for (let i = 0; i < 200; i++) {
  const dir = path.join(root200, 'proj-' + (i % 20)); fs.mkdirSync(dir, { recursive: true });
  const recs = []; for (let k = 0; k < 40; k++) { recs.push(U(NOW - 9e5 + k * 10, 'prompt ' + k, '/home/you/p' + (i % 20))); recs.push(A(NOW - 9e5 + k * 10 + 5, [txt('reply ' + k + ' ' + 'lorem '.repeat(200))], '/home/you/p' + (i % 20))); }
  if (i % 4 === 0) recs.push(U(NOW - 8e5, 'last', '/home/you/p0'), A(NOW - 7e5, [txt('Waiting for you. Which option?')], '/home/you/p0'));
  const f = path.join(dir, `id${String(i).padStart(4, '0')}-0000-4000-8000-000000000000.jsonl`); fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n') + '\n');
  const d = new Date(NOW - 7e5); fs.utimesSync(f, d, d);
}
const s200 = new W.Scanner({ root: root200, now: () => NOW });
const t0 = process.hrtime.bigint(); const r200 = s200.scan(true); const cold = Number(process.hrtime.bigint() - t0) / 1e6;
const t1b = process.hrtime.bigint(); s200.scan(true); const warm = Number(process.hrtime.bigint() - t1b) / 1e6;
console.log(`TIMING  200 transcripts: first scan ${cold.toFixed(0)} ms (${s200.stats.reads} tail reads, ${(s200.stats.bytes / 1048576).toFixed(1)} MB), repeat scan (nothing changed) ${warm.toFixed(0)} ms`);
ok('200 transcripts: the 50 waiting ones are found', r200.length === 50, String(r200.length));
ok('200 transcripts: first scan under 3 s, repeat scan under 1 s', cold < 3000 && warm < 1000, `${cold.toFixed(0)} / ${warm.toFixed(0)} ms`);
fs.writeFileSync(path.join(tmp, 'waiting-timing.json'), JSON.stringify({ files: 200, firstMs: Math.round(cold), repeatMs: Math.round(warm), reads: s200.stats.reads }));

// ---- view: alert and open ----
function rig(settings, hasExt) {
  const log = { msgs: [], opened: [], clip: [], posted: [] };
  const vscode = {
    workspace: { getConfiguration: () => ({ get: k => settings[k], inspect: k => ({ globalValue: settings[k] }) }) },
    window: { showInformationMessage: async (m, ...b) => { log.msgs.push(m); return undefined; } },
    env: { openExternal: async u => { log.opened.push(String(u)); return true; }, clipboard: { writeText: async t => { log.clip.push(t); } } },
    extensions: { getExtension: id => (hasExt && id === 'anthropic.claude-code' ? {} : undefined) },
    Uri: { parse: s => s, joinPath: (b, ...p) => p.join('/') },
  };
  const v = new WaitingView({ vscode, extensionUri: 'x', projectsRoot: () => root, log: () => {} });
  v.view = { visible: true, webview: { postMessage: m => log.posted.push(m) } };
  v.getScanner().o.maxAgeDays = 100000; v.scanner.o.now = () => NOW;
  return { v, log };
}
(async () => {
  let { v, log } = rig({ waitingAlert: true }, true);
  v.refresh(true);
  ok('first look: chats already waiting raise no notification', log.msgs.length === 0 && v.rows.length >= 2);
  const fNew = writeChat('C--Work-newq', '33330000-0000-4000-8000-000000000010', [U(NOW - 9e5, 'go', 'C:\\Work\\newq'), A(NOW - 6e5, [txt('Do you want the long version?')], 'C:\\Work\\newq')], NOW - 6e5);
  v.refresh(true); await new Promise(r => setTimeout(r, 20));
  ok('a chat that starts waiting while the alert setting is on gives exactly one notification', log.msgs.length === 1 && /newq/.test(log.msgs[0]) && /Do you want the long version\?/.test(log.msgs[0]), JSON.stringify(log.msgs));
  v.refresh(true); await new Promise(r => setTimeout(r, 20));
  ok('the same chat does not notify again', log.msgs.length === 1);
  ({ v, log } = rig({ waitingAlert: false }, true)); v.refresh(true);
  writeChat('C--Work-newq2', '44440000-0000-4000-8000-000000000011', [U(NOW - 9e5, 'go', 'C:\\Work\\newq2'), A(NOW - 6e5, [txt('Another one?')], 'C:\\Work\\newq2')], NOW - 6e5);
  v.refresh(true); await new Promise(r => setTimeout(r, 20));
  ok('with the alert setting off (the default) no notification is shown', log.msgs.length === 0 && v.rows.some(r => r.project === 'newq2'));
  // RED arm: the same rig with an alert that ignores the setting
  const hsrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'waiting-host.js'), 'utf8');
  const t2 = "this.cfg('waitingAlert', false) === true";
  ok('mutant target present (waiting-host.js)', hsrc.includes(t2));
  for (const n of fs.readdirSync(path.join(__dirname, '..', 'lib'))) fs.cpSync(path.join(__dirname, '..', 'lib', n), path.join(tmp, n), { recursive: true });   // the copy needs its neighbours
  fs.writeFileSync(path.join(tmp, 'waiting-host.js'), hsrc.replace(t2, 'true'));
  const MV = require(path.join(tmp, 'waiting-host.js')).WaitingView;
  const mlog = { msgs: [] };
  const mv = new MV({ vscode: { workspace: { getConfiguration: () => ({ get: () => false }) }, window: { showInformationMessage: async m => { mlog.msgs.push(m); } }, Uri: {}, env: {}, extensions: {} }, extensionUri: 'x', projectsRoot: () => root, log() {} });
  mv.getScanner().o.maxAgeDays = 100000; mv.scanner.o.now = () => NOW; mv.refresh(true);
  writeChat('C--Work-newq3', '55550000-0000-4000-8000-000000000012', [U(NOW - 9e5, 'go', 'C:\\Work\\newq3'), A(NOW - 6e5, [txt('Third one?')], 'C:\\Work\\newq3')], NOW - 6e5);
  mv.refresh(true); await new Promise(r => setTimeout(r, 20));
  ok('RED arm: an alert that ignores the setting shows a notification with the setting off (the off-by-default check fails)', mlog.msgs.length >= 1);
  // open
  ({ v, log } = rig({}, true)); v.refresh(true);
  const row = v.rows[0];
  v.d.vscode.workspace.workspaceFolders = [{ uri: { fsPath: path.basename(path.dirname(row.file)) } }];   // the chat's own folder is open
  await v.open(row.id);
  ok('with Claude Code installed, a click asks it to open that chat (its own vscode:// address with the session id)', log.opened.length === 1 && log.opened[0] === `vscode://anthropic.claude-code/open?session=${row.id}` && log.clip.length === 0, JSON.stringify(log.opened));
  ({ v, log } = rig({}, true)); v.refresh(true);
  v.d.vscode.env.uriScheme = 'cursor';   // a VS Code fork: the address must use the fork's own scheme, or the chat opens in a different editor
  v.d.vscode.workspace.workspaceFolders = [{ uri: { fsPath: path.basename(path.dirname(v.rows[0].file)) } }];
  await v.open(v.rows[0].id);
  ok('in an editor with its own address scheme (Cursor), the click opens the chat in that editor, not in VS Code', log.opened.length === 1 && log.opened[0] === `cursor://anthropic.claude-code/open?session=${v.rows[0].id}`, JSON.stringify(log.opened));
  ({ v, log } = rig({}, false)); v.refresh(true);
  await v.open(v.rows[0].id);
  ok('without Claude Code, a click copies the resume command and says so', log.opened.length === 0 && /claude --resume /.test(log.clip[0]) && log.posted.some(m => m.type === 'note' && /copied/.test(m.text)), JSON.stringify(log.clip));
  await v.open('no-such-id');
  ok('an id that is no longer waiting says so and does nothing else', log.posted.some(m => m.type === 'note' && /no longer waiting/.test(m.text)));
  ok('the view manifest declares the view and two settings (alert default off)', (() => {
    const pkg = require('../package.json'); const pr = pkg.contributes.configuration.properties;
    return pkg.contributes.views.chatRibbon.some(x => x.id === 'chatRibbon.waiting') && pr['chatRibbon.waitingAlert'].default === false && pr['chatRibbon.waitingMaxAgeDays'].default === 14;
  })());
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
