// Decision file: read, merge, answer, and the "hidden until the setting names a file" rule.
// RED arms: a naive writer (no re-read) lets a decision be answered twice; the same checks must catch it.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const D = require('../lib/decisionfile');

let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-dec-'));
const NOW = Date.parse('2026-03-02T12:00:00Z');

// ---- read and merge ----
const example = fs.readFileSync(path.join(__dirname, '..', 'examples', 'decisions.example.jsonl'), 'utf8');
const recs = D.parse(example);
ok('the shipped example parses to 3 decisions', recs.length === 3, recs.map(r => r.id + ':' + r.state).join(' '));
ok('later lines merge over earlier ones (asked, answered, acted -> acted, question kept)', recs.find(r => r.id === 'demo-3').state === 'acted' && recs.find(r => r.id === 'demo-3').question.startsWith('Delete the three'));
ok('open list: 2 open, oldest first', D.openList(recs).map(r => r.id).join() === 'demo-1,demo-2', D.openList(recs).map(r => r.id).join());
ok('done list holds the acted one', D.doneList(recs).map(r => r.id).join() === 'demo-3');
ok('string options become { key, label }, objects keep recommended', recs.find(r => r.id === 'demo-2').options[0].label === 'Green' && recs.find(r => r.id === 'demo-1').options[0].recommended === true);
const messy = ['', 'not json', '{"no":"id"}', '{"id":"a","question":"Q1"}', '[1,2]', '{"id":"b","question":"Q2","state":"weird"}', '{"id":"a","state":"answered","answer":"x"}'].join('\n');
const mr = D.parse(messy);
ok('bad lines and unknown states are skipped, not fatal', mr.length === 2 && mr.find(r => r.id === 'b').state === 'open' && mr.find(r => r.id === 'a').state === 'answered');
ok('a decision with no question text is not listed', D.openList(D.parse('{"id":"z","state":"open"}')).length === 0);
ok('a missing file reads as empty, not an error', (() => { const r = D.readFile(path.join(tmp, 'nope.jsonl')); return r.records.length === 0 && r.error === null && r.missing; })());
ok('no file set reads as empty', D.readFile('').records.length === 0 && D.readFile('').missing === true);

// ---- the bar ----
const bar = D.buildBar(recs, NOW);
ok('the bar lists every open record with its age, no lane split', bar.waiting.length === 2 && bar.waiting[0].ageText === '3 h' && bar.waiting[1].ageText === '1 h', bar.waiting.map(w => w.ageText).join());
ok('age text', D.ageText('2026-03-02T11:59:50Z', NOW) === 'just now' && D.ageText('2026-03-02T11:30:00Z', NOW) === '30 min' && D.ageText('2026-02-27T12:00:00Z', NOW) === '3 d' && D.ageText('nonsense', NOW) === '');
ok('the bar signature changes when the open list changes', D.signature(bar) !== D.signature(D.buildBar(D.openList(recs).slice(1), NOW)));

// ---- answering ----
const f = path.join(tmp, 'd.jsonl');
fs.writeFileSync(f, example);
const before = fs.readFileSync(f, 'utf8');
const a1 = D.answer(f, 'demo-1', 'publish', new Date('2026-03-02T12:01:00Z'));
const after = fs.readFileSync(f, 'utf8');
ok('answering by option key saves, and stores the option label', a1.saved && JSON.parse(after.trim().split('\n').pop()).answer === 'Publish with a warning note');
ok('the file only grew: the old text is untouched and one line was added', after.startsWith(before) && after.slice(before.length).split('\n').filter(Boolean).length === 1);
const lastLine = JSON.parse(after.trim().split('\n').pop());
ok('the line has the documented fields', lastLine.id === 'demo-1' && lastLine.state === 'answered' && lastLine.answered_at === '2026-03-02T12:01:00.000Z' && lastLine.answered_by === 'chat-ribbon');
const r2 = D.parse(after);
ok('the decision is now answered and leaves the open list', r2.find(r => r.id === 'demo-1').state === 'answered' && D.openList(r2).map(r => r.id).join() === 'demo-2');
const a2 = D.answer(f, 'demo-1', 'hold');
ok('a second answer to the same decision is refused and writes nothing', !a2.saved && /Already answered/.test(a2.message) && fs.readFileSync(f, 'utf8') === after, a2.message);
const a3 = D.answer(f, 'demo-2', 'Something else entirely');
ok('free text is stored as typed', a3.saved && D.parse(fs.readFileSync(f, 'utf8')).find(r => r.id === 'demo-2').answer === 'Something else entirely');
ok('an unknown id, an empty answer and a missing file are refused', !D.answer(f, 'nope', 'x').saved && !D.answer(f, 'demo-2', '   ').saved && !D.answer('', 'demo-2', 'x').saved && !D.answer(path.join(tmp, 'none.jsonl'), 'demo-2', 'x').saved);
ok('a 12,001-character answer is refused', !D.answer(f, 'demo-2', 'x'.repeat(12001)).saved);
// a file that does not end with a newline still gets a clean new line
const g = path.join(tmp, 'g.jsonl');
fs.writeFileSync(g, '{"id":"q","question":"No newline at the end?","options":["Yes"]}');
ok('an answer is appended on its own line when the file has no final newline', D.answer(g, 'q', 'Yes').saved && fs.readFileSync(g, 'utf8').split('\n').filter(Boolean).length === 2 && D.parse(fs.readFileSync(g, 'utf8'))[0].state === 'answered');

// an id shaped like 3:1 is a valid decision id (the rail's bar uses its own message type, so it is not mistaken for a transcript option click)
const idf = path.join(tmp, 'id.jsonl');
fs.writeFileSync(idf, '{"id":"3:1","question":"Odd id?","options":["Yes"]}\n');
ok('a decision id like 3:1 can be answered', D.answer(idf, '3:1', 'Yes').saved);
const railSrc = fs.readFileSync(path.join(__dirname, '..', 'media', 'rail.js'), 'utf8'), extSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'core.js'), 'utf8');
ok('the bar posts its own message type and the host routes it without an id-shape test', /type: 'answerDecision'/.test(railSrc) && /case 'answerDecision'/.test(extSrc) && !/\\d\+:\\d\+/.test(extSrc));

// ---- RED arm: a copy of the module without the "still open" check answers twice ----
const srcText = fs.readFileSync(path.join(__dirname, '..', 'lib', 'decisionfile.js'), 'utf8');
const guard = "if (rec.state !== 'open') return";
ok('mutant target present (the mutant can differ)', srcText.includes(guard));
const mutFile = path.join(tmp, 'mut-decisionfile.js');
fs.writeFileSync(mutFile, srcText.replace(guard, "if (false) return").replace("require('./safefs')", 'require(' + JSON.stringify(path.join(__dirname, '..', 'lib', 'safefs.js')) + ')'));
const M = require(mutFile);
const h = path.join(tmp, 'h.jsonl');
fs.writeFileSync(h, '{"id":"r","question":"Once only?","options":["Yes","No"]}\n');
M.answer(h, 'r', 'Yes');
const second = M.answer(h, 'r', 'No');
ok('RED arm: without the check a second answer is accepted (the refusal test above would go red)', second.saved === true);

// ---- hidden until the setting names a file: the view, the setting and the context key ----
const pkg = require('../package.json');
const view = pkg.contributes.views.chatRibbon.find(v => v.id === 'chatRibbon.decisions');
ok('the Open decisions view is declared with a when-clause on chatRibbon.hasDecisionFile', !!view && String(view.when).startsWith('chatRibbon.hasDecisionFile'));
ok('the setting chatRibbon.decisionFile defaults to empty', pkg.contributes.configuration.properties['chatRibbon.decisionFile'].default === '');
ok('the ribbon has no when-clause (always shown)', !pkg.contributes.views.chatRibbon.find(v => v.id === 'chatRibbon.promptRail').when);

// activate() with a stubbed vscode: the context key follows the setting
const Module = require('module');
function activateWith(settingValue) {
  const calls = [];
  const noop = () => ({ dispose() {} });
  const vscode = {
    Uri: { joinPath: (b, ...p) => ({ fsPath: path.join(b.fsPath || b, ...p) }), file: p => ({ fsPath: p }) },
    workspace: { getConfiguration: () => ({ get: k => (k === 'decisionFile' ? settingValue : k === 'followClear' ? true : ''), inspect: k => ({ globalValue: k === 'decisionFile' ? settingValue : undefined }) }), onDidChangeConfiguration: noop, workspaceFolders: [] },
    window: { registerWebviewViewProvider: noop, createOutputChannel: () => ({ appendLine() {} }), tabGroups: { onDidChangeTabs: noop, onDidChangeTabGroups: noop }, setStatusBarMessage() {}, showQuickPick() {} },
    commands: { executeCommand: (...a) => { calls.push(a); return Promise.resolve(); }, registerCommand: noop },
    TabInputWebview: function () {},
  };
  const orig = Module._load;
  Module._load = function (req, ...a) { return req === 'vscode' ? vscode : orig.call(this, req, ...a); };
  try {
    delete require.cache[require.resolve('../extension.js')]; delete require.cache[require.resolve('../lib/core.js')];
    const subs = [];
    require('../extension.js').activate({ subscriptions: subs, extensionUri: { fsPath: path.join(__dirname, '..') } });
    subs.forEach(s => s && s.dispose && s.dispose());
  } finally { Module._load = orig; }
  return calls.filter(c => c[0] === 'setContext' && c[1] === 'chatRibbon.hasDecisionFile').map(c => c[2]);
}
ok('with no decision file set the context key is false (view hidden)', activateWith('').join() === 'false');
ok('with a decision file set the context key is true (view shown)', activateWith(f).join() === 'true');
ok('a blank setting counts as unset', activateWith('   ').join() === 'false');

// ---- DecisionsView: reads the file, posts it, writes the answer back ----
{
  const vscode = { Uri: { joinPath: (b, ...p) => ({ fsPath: path.join(b.fsPath || b, ...p) }), file: p => ({ fsPath: p }) }, workspace: { getConfiguration: () => ({ get: () => f, inspect: () => ({ globalValue: f }) }), onDidChangeConfiguration() {} }, window: {}, commands: {} };
  const orig = Module._load;
  Module._load = function (req, ...a) { return req === 'vscode' ? vscode : orig.call(this, req, ...a); };
  let ext; try { delete require.cache[require.resolve('../extension.js')]; delete require.cache[require.resolve('../lib/core.js')]; ext = require('../extension.js'); } finally { Module._load = orig; }
  const k = path.join(tmp, 'v.jsonl'); fs.writeFileSync(k, example);
  vscode.workspace.getConfiguration = () => ({ get: () => k, inspect: () => ({ globalValue: k }) });
  const posted = [];
  const view = new ext.DecisionsView({ extensionUri: { fsPath: path.join(__dirname, '..') } });
  view.view = { visible: true, webview: { postMessage: m => posted.push(m) }, set badge(v) { this._b = v; }, get badge() { return this._b; } };
  view.refresh();
  const d = posted.find(m => m.type === 'data');
  ok('the view posts the open decisions and the done list', d && d.open.length === 2 && d.done.length === 1 && d.file === k);
  ok('the view badge shows the open count', view.view.badge && view.view.badge.value === 2);
  view.onMessage({ type: 'answer', id: 'demo-2', text: 'Blue' });
  const res = posted.find(m => m.type === 'result');
  ok('an answer through the view is written to the file and reported', res && res.saved === true && D.parse(fs.readFileSync(k, 'utf8')).find(r => r.id === 'demo-2').answer === 'Blue');
  const again = posted.filter(m => m.type === 'data').pop();
  ok('the view refreshes after the answer: one open decision left', again.open.length === 1);
  view.stop();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
