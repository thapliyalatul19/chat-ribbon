// Feature 1: next / previous / first / last / go-to prompt. Pure target(), the controller with a mocked vscode, the one-at-a-time
// chat scroll, a chat joined across /clear, and the keybindings in package.json.
// RED arms: a target() that wraps past the ends, and a controller that lets chat scrolls overlap.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const nav = require('../lib/nav');
const { NavController, COMMANDS } = require('../lib/nav-host');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok('target: next/prev step by one', nav.target('next', 2, 5) === 3 && nav.target('prev', 2, 5) === 1);
ok('target: first and last', nav.target('first', 3, 5) === 0 && nav.target('last', 1, 5) === 4);
ok('target: at the ends the selection stays (no wrap)', nav.target('next', 4, 5) === 4 && nav.target('prev', 0, 5) === 0);
ok('target: nothing selected: next = first, previous = last', nav.target('next', null, 5) === 0 && nav.target('prev', null, 5) === 4);
ok('target: go to is 1-based and checked', nav.target('goto', null, 5, '3') === 2 && nav.target('goto', null, 5, '0') === null && nav.target('goto', null, 5, '6') === null && nav.target('goto', null, 5, 'x') === null && nav.target('goto', null, 5, '2x') === null);
ok('target: no prompts = nowhere to go', nav.target('next', null, 0) === null);

function rig(prompts, file = 'a.jsonl') {
  const log = { jumps: [], select: [], status: [], active: 0, maxActive: 0, inputs: [] };
  const vscode = { window: { setStatusBarMessage: m => log.status.push(m), showInputBox: async o => { log.inputs.push(o); return log.answer; } } };
  const c = new NavController({
    vscode, log: () => {},
    jump: async t => { log.active++; log.maxActive = Math.max(log.maxActive, log.active); await new Promise(r => setTimeout(r, 25)); log.jumps.push(t); log.active--; },
    getData: () => ({ file, prompts }),
    postSelect: (i, f) => log.select.push(i),
  });
  return { c, log };
}
const prompts = Array.from({ length: 5 }, (_, i) => ({ index: i, text: 'prompt number ' + i, part: 0 }));

(async () => {
  let { c, log } = rig(prompts);
  await c.run('next'); await c.idle();
  ok('next from nothing selects the first prompt and scrolls the chat to it', eq(log.select, [0]) && eq(log.jumps, ['prompt number 0']));
  await c.run('last'); await c.run('prev'); await c.idle();
  ok('last then previous', eq(log.select, [0, 4, 3]));
  await c.run('first'); await c.run('prev'); await c.idle();
  ok('previous on the first prompt stays and says so', log.select[log.select.length - 1] === 0 && log.status.some(s => /first prompt/.test(s)));
  log.answer = '3'; await c.run('goto'); await c.idle();
  ok('go to asks for a number and lands on it', log.inputs.length === 1 && log.select[log.select.length - 1] === 2 && log.jumps[log.jumps.length - 1] === 'prompt number 2');
  ok('the number box refuses a bad number', log.inputs[0].validateInput('9') !== null && log.inputs[0].validateInput('4') === null);
  log.answer = undefined; const before = log.select.length; await c.run('goto');
  ok('escape in the number box does nothing', log.select.length === before);
  c.select(1, 'a.jsonl'); await c.run('next'); await c.idle();
  ok('a click in the rail sets the starting point', log.select[log.select.length - 1] === 2);

  // quick presses: scrolls never overlap, and the newest request wins
  ({ c, log } = rig(prompts));
  await Promise.all([c.run('next'), c.run('next'), c.run('next'), c.run('next')]); await c.idle();
  ok('four quick presses: never two chat scrolls at once', log.maxActive === 1, 'max ' + log.maxActive);
  ok('four quick presses: the last scroll goes to the prompt the selection ended on', log.jumps[log.jumps.length - 1] === 'prompt number 3' && log.select[log.select.length - 1] === 3, JSON.stringify(log.jumps));
  ok('the in-between scrolls are skipped (at most first + last)', log.jumps.length <= 2, String(log.jumps.length));

  // joined across /clear: earlier part is in the rail, not in the chat
  const joined = [{ index: 0, text: 'old one', part: 0 }, { index: 1, text: '/clear', part: 1 }, { index: 2, text: 'new one', part: 1 }];
  ({ c, log } = rig(joined));
  await c.run('first'); await c.idle();
  ok('joined chat: the rail selects a prompt from before /clear, the chat is not asked to find it, and it says why', eq(log.select, [0]) && log.jumps.length === 0 && log.status.some(s => /before \/clear/.test(s)));
  await c.run('next'); await c.run('next'); await c.idle();
  ok('joined chat: moving on into the current part scrolls the chat again', log.select[log.select.length - 1] === 2 && log.jumps[log.jumps.length - 1] === 'new one');
  ({ c, log } = rig([])); await c.run('next');
  ok('no prompts: a message, no crash', log.status.length === 1 && log.select.length === 0);
  ({ c, log } = rig(prompts, 'a.jsonl')); await c.run('last'); await c.idle();
  ok('a different chat starts with nothing selected', c.selectedFor('b.jsonl') === null && c.selectedFor('a.jsonl') === 4);

  // package.json
  const pkg = require('../package.json');
  const cmds = pkg.contributes.commands.map(x => x.command);
  const kb = pkg.contributes.keybindings;
  const keyOf = b => b['key'];
  ok('all five commands are declared and registered by the controller', Object.keys(COMMANDS).every(k => cmds.includes(k)) && Object.keys(COMMANDS).length === 5);
  ok('each command has a default key with a "when" that limits it to the chat or the rail', Object.keys(COMMANDS).every(k => kb.some(b => b.command === k && keyOf(b) && /claudeVSCodePanel/.test(b.when) && /chatRibbon\.promptRail/.test(b.when))));
  const taken = ['alt+k', 'alt+y', 'shift+alt+y', 'ctrl+alt+k', 'ctrl+n', 'ctrl+alt+f', 'ctrl+shift+t', 'cmd+escape', 'cmd+n', 'cmd+shift+t', 'cmd+alt+k', 'cmd+shift+escape'];
  ok('no default key is one of Claude Code\'s own default keys', kb.every(b => !taken.includes(keyOf(b).toLowerCase().replace('alt+shift', 'shift+alt'))));
  ok('no two default keys are the same', new Set(kb.map(keyOf)).size === kb.length);

  // RED arm 1: wrapping target
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'nav.js'), 'utf8');
  const t1 = 'Math.min(c + 1, count - 1)';
  ok('mutant target present (nav.js)', src.includes(t1));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
  fs.writeFileSync(path.join(dir, 'nav.js'), src.replace(t1, '(c + 1) % count'));
  const m1 = require(path.join(dir, 'nav.js'));
  ok('RED arm: a target() that wraps at the end goes past the last prompt (the no-wrap check fails)', m1.target('next', 4, 5) !== 4);
  // RED arm 2: overlapping scrolls
  const hs = fs.readFileSync(path.join(__dirname, '..', 'lib', 'nav-host.js'), 'utf8');
  const t2 = 'if (this.running) return;';
  ok('mutant target present (nav-host.js)', hs.includes(t2));
  fs.copyFileSync(path.join(__dirname, '..', 'lib', 'nav.js'), path.join(dir, 'nav.js'));
  fs.writeFileSync(path.join(dir, 'nav-host.js'), hs.replace(t2, ''));
  const M = require(path.join(dir, 'nav-host.js')).NavController;
  const lg = { active: 0, max: 0 };
  const mc = new M({ vscode: { window: { setStatusBarMessage() {} } }, log() {}, getData: () => ({ file: 'a', prompts }), postSelect() {},
    jump: async () => { lg.active++; lg.max = Math.max(lg.max, lg.active); await new Promise(r => setTimeout(r, 20)); lg.active--; } });
  mc.scroll('a'); mc.scroll('b'); await new Promise(r => setTimeout(r, 80));
  ok('RED arm: a controller that lets scrolls overlap shows two at once (the one-at-a-time check fails)', lg.max >= 2, 'max ' + lg.max);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
