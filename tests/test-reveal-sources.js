// Reveal counts open rows from every source (decision file and add-ons).
'use strict';
const { Reveal } = require('../lib/decision-reveal');
const { DecisionHub } = require('../lib/api');

let passed = 0, failed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.log('FAIL: ' + what); } };

function rig(enabled = true) {
  const fileRows = [], addRows = [];
  const hub = new DecisionHub({ minGapMs: 0 });
  hub.setBuiltin({ id: 'file', label: 'Decision file', list: () => fileRows });
  const shown = [], file = { path: 'first.jsonl' };
  const rv = new Reveal({ vscode: { commands: { executeCommand() {} } }, getOpenRows: () => hub.openRows(), getFile: () => file.path, getView: () => ({ show: p => shown.push(p) }),
    enabled: () => enabled, log() {} });
  const add = (id, rows, extra) => hub.add({ id, label: id, list: () => rows, answer: () => ({ ok: true }), ...extra }, fn => ({ dispose: fn }));
  const row = (id) => ({ id, state: 'open', question: 'Question ' + id + '?', asked_at: '2026-03-02T09:00:00Z' });
  const look = () => { hub.poll(null, true); return rv.check(); };
  return { hub, file, fileRows, addRows, shown, rv, add, row, look };
}

// new add-on row -> one reveal; same row next look -> none
{
  const r = rig(); r.add('other', r.addRows); r.look();
  r.addRows.push(r.row('a1')); r.look();
  ok(r.shown.length === 1 && r.shown[0] === true, 'a new add-on row reveals the view once, without taking focus');
  r.look(); r.look();
  ok(r.shown.length === 1, 'the same add-on row does not reveal it again');
}
// rows open at the first look do not count
{
  const r = rig(); r.addRows.push(r.row('old')); r.add('other', r.addRows); r.look(); r.look();
  ok(r.shown.length === 0, 'an add-on row open at the first look does not reveal');
}
// new file row -> one reveal
{
  const r = rig(); r.look(); r.fileRows.push(r.row('f1')); r.look();
  ok(r.shown.length === 1, 'a new decision-file row reveals the view once');
}
// the same row id in two sources stays distinct
{
  const a = [], b = [];
  const r = rig(); r.add('one', a); r.add('two', b); r.look();
  a.push(r.row('x')); r.look(); b.push(r.row('x')); r.look();
  ok(r.shown.length === 2, 'two sources with the same row id count separately');
}
// choosing another decision file: its open rows are not new, a later one is
{
  const r = rig(); r.fileRows.push(r.row('f1')); r.look();
  r.file.path = 'second.jsonl'; r.fileRows.splice(0, 1, r.row('s1')); r.look();
  ok(r.shown.length === 0, 'rows already open in a newly chosen decision file do not reveal');
  r.fileRows.push(r.row('s2')); r.look();
  ok(r.shown.length === 1, 'a row added to the newly chosen file reveals');
}
// setting off -> none
{
  const r = rig(false); r.add('other', r.addRows); r.look(); r.addRows.push(r.row('a')); r.fileRows.push(r.row('f')); r.look();
  ok(r.shown.length === 0, 'with the setting off nothing is revealed for any source');
}
// a source whose list() throws
{
  const r = rig(); r.add('bad', null, { list: () => { throw new Error('boom'); } }); r.add('good', r.addRows); r.look();
  r.addRows.push(r.row('g1'));
  let threw = false, fresh = [];
  try { fresh = r.look(); } catch { threw = true; }
  ok(!threw && r.shown.length === 1 && fresh.length === 1, 'a throwing source does not break the check; other rows still count');
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
