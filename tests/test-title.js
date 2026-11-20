// An unrenamed chat tab is labelled with its ai-title, so sessionTitle must fall
// back to it; a /rename (custom-title) still wins. Red control: custom-only lookup misses the tab.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const rail = require(path.join(__dirname, '..', 'lib', 'rail.js'));
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'title-'));
const w = (n, recs) => { const f = path.join(dir, n); fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n')); return f; };

const aiOnly = w('a.jsonl', [{ type: 'ai-title', aiTitle: 'Old name' }, { type: 'ai-title', aiTitle: 'Fix the login bug in the settings page' }]);
const both = w('b.jsonl', [{ type: 'ai-title', aiTitle: 'Auto' }, { type: 'custom-title', customTitle: 'Renamed Chat 1' }]);
const none = w('c.jsonl', [{ type: 'user', message: { content: 'hi' } }]);

ok('unrenamed tab: newest ai-title is the name', rail.sessionTitle(aiOnly) === 'Fix the login bug in the settings page', rail.sessionTitle(aiOnly));
ok('renamed tab: custom title wins over ai-title', rail.sessionTitle(both) === 'Renamed Chat 1');
ok('negative control: no title records -> null, no crash', rail.sessionTitle(none) === null);
// Red control: the custom-title-only lookup (custom-title only) returns nothing for the unrenamed tab.
const old = f => { let t = null; for (const m of fs.readFileSync(f, 'utf8').matchAll(/"type":"custom-title","customTitle":"((?:[^"\\]|\\.)*)"/g)) t = m[1]; return t; };
ok('red control: custom-only lookup misses the unrenamed tab', old(aiOnly) === null);

// Claude Code shortens long tab labels ("Fix the login bug in th…").
const S = [{ id: 'new', t: 'Sprint notes', alt: 'Team A' }, { id: 'old', t: 'Fix the login bug in the settings page', alt: 'Team A' }];
const names = s => [s.t, s.alt];
const m = l => (rail.matchTab(l, S, names) || {}).id;
ok('shortened label matches the long title', m('Fix the login bug in th…') === 'old', m('Fix the login bug in th…'));
ok('short label still matches exactly', m('Sprint notes') === 'new');
ok('alternate name still matches (newest wins)', m('Team A') === 'new');
ok('negative control: a full label that is only a prefix does NOT match', m('Fix the login') === undefined);
ok('negative control: unknown label -> null', rail.matchTab('Halloween automation…', S, names) === null);

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
