// Fails if any tracked file carries a tool-credit line or an internal work-tracking name.
// Run: node tests/test-no-internal-names.js (also run by npm test).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter(f => !/\.(png|jpg|jpeg|gif|vsix|ico)$/i.test(f));
// Patterns are built from pieces so this file does not match itself.
const j = (...p) => p.join('');
const banned = [
  new RegExp(j('co-author', 'ed-by'), 'i'),
  new RegExp(j('generated', ' with'), 'i'),
  new RegExp(j('(built|written)', ' by (claude|chatgpt|an ai|an assistant)'), 'i'),
  new RegExp(j('\\b', 'rel', '\\d+'), 'i'),
  new RegExp(j('\\b', 'strip', '\\d+\\b'), 'i'),
  new RegExp(j('\\b', 'so', 'l', '[-_]'), 'i'),
  new RegExp(j('pack', 'et-'), 'i'),
  new RegExp(j('pack', 'ets[\\\\/]'), 'i'),
  new RegExp(j('walk', '-?kit'), 'i'),
  new RegExp('\\b(' + ['fa' + 'ble', 'as' + 'tra', 'non' + 'sc', 'n' + 'sc', 'son' + 'net', 'op' + 'us', 'cod' + 'ex', 'lu' + 'na', 'ter' + 'ra', 'so' + 'l'].join('|') + ')\\b', 'i'),
];
// Descriptive product phrases that are allowed to contain a banned word. Keep this list empty unless a real product phrase needs it.
const allowed = [];

const problems = [];
for (const f of files) {
  let text;
  try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
  text.split(/\r?\n/).forEach((line, i) => {
    let l = line;
    for (const a of allowed) l = l.split(a).join('');
    for (const re of banned) if (re.test(l)) problems.push(`${f}:${i + 1}: matches ${re}`);
  });
}
if (problems.length) { console.error('INTERNAL NAME CHECK FAILED (' + problems.length + ' hits):\n  ' + problems.join('\n  ')); process.exit(1); }
console.log('internal name check passed (' + files.length + ' files)');
