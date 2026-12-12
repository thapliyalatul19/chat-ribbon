// Settings under the new name (chatRibbon.*) and the old name (housePanel.*): the old key is still read, the new key wins.
// RED arm: a reader that ignores the old key, and one where the old key beats the new key, must each fail the same checks.
'use strict';
const cfg = require('../lib/config');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  - ' + i : ''}`); };

// A fake VS Code: settings = { 'chatRibbon.x': v, 'housePanel.x': v } are "set by the user"; defaults are what the package declares.
function fake(set, defaults) {
  const section = name => ({
    get: k => (set[name + '.' + k] !== undefined ? set[name + '.' + k] : defaults[k]),
    inspect: k => ({ key: name + '.' + k, defaultValue: defaults[k], globalValue: set[name + '.' + k] }),
  });
  return { workspace: { getConfiguration: section } };
}
const defaults = { decisionFile: '', waitingMaxAgeDays: 14, followClear: true };

ok('nothing set: the default', cfg.getSetting(fake({}, defaults), 'waitingMaxAgeDays') === 14);
ok('only the new key set: its value', cfg.getSetting(fake({ 'chatRibbon.waitingMaxAgeDays': 3 }, defaults), 'waitingMaxAgeDays') === 3);
ok('only the OLD key set: its value is still read', cfg.getSetting(fake({ 'housePanel.decisionFile': '/old/d.jsonl' }, defaults), 'decisionFile') === '/old/d.jsonl');
ok('both set: the new key wins', cfg.getSetting(fake({ 'housePanel.waitingMaxAgeDays': 30, 'chatRibbon.waitingMaxAgeDays': 3 }, defaults), 'waitingMaxAgeDays') === 3);
ok('old key set to false is still read (false is a value)', cfg.getSetting(fake({ 'housePanel.followClear': false }, defaults), 'followClear') === false);
ok('new key set to the default value still beats an old key', cfg.getSetting(fake({ 'housePanel.followClear': false, 'chatRibbon.followClear': true }, defaults), 'followClear') === true);

const ev = names => ({ affectsConfiguration: k => names.includes(k) });
ok('a change to the old key is noticed', cfg.affects(ev(['housePanel.decisionFile']), 'decisionFile'));
ok('a change to the new key is noticed', cfg.affects(ev(['chatRibbon.decisionFile']), 'decisionFile'));
ok('an unrelated change is not', !cfg.affects(ev(['chatRibbon.followClear']), 'decisionFile'));

// package.json: every setting exists under both names, same default; the old ones say they are renamed.
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const props = pkg.contributes.configuration.properties;
const newKeys = Object.keys(props).filter(k => k.startsWith('chatRibbon.'));
const NEW_ONLY = ['chatRibbon.keyboardShortcuts', 'chatRibbon.permissionWaitFolder', 'chatRibbon.scrollChatByPaste', 'chatRibbon.hideEmptySections', 'chatRibbon.revealScope', 'chatRibbon.update.folder', 'chatRibbon.update.allowPrerelease'];   // introduced under the new name: no housePanel twin
ok('there are 14 chatRibbon settings', newKeys.length === 14, newKeys.length);
ok('each but the seven new ones (keyboardShortcuts, permissionWaitFolder, scrollChatByPaste, hideEmptySections, revealScope, update.folder, update.allowPrerelease) has a housePanel twin with the same default and a "renamed" message', newKeys.filter(k => !NEW_ONLY.includes(k)).every(k => { const o = props[k.replace('chatRibbon.', 'housePanel.')]; return o && o.default === props[k].default && /Renamed to/.test(o.deprecationMessage || ''); }));
ok('no other housePanel keys', Object.keys(props).length === newKeys.length * 2 - NEW_ONLY.length);

// RED arms.
const reader = { ignoresOld: (v, k) => v.workspace.getConfiguration('chatRibbon').get(k),
  oldWins: (v, k) => { const o = v.workspace.getConfiguration('housePanel'); return cfg.isSet(o.inspect(k)) ? o.get(k) : v.workspace.getConfiguration('chatRibbon').get(k); } };
ok('RED: a reader that ignores the old key fails the old-key check', reader.ignoresOld(fake({ 'housePanel.decisionFile': '/old/d.jsonl' }, defaults), 'decisionFile') !== '/old/d.jsonl');
ok('RED: a reader where the old key wins fails the new-key-wins check', reader.oldWins(fake({ 'housePanel.waitingMaxAgeDays': 30, 'chatRibbon.waitingMaxAgeDays': 3 }, defaults), 'waitingMaxAgeDays') !== 3);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
