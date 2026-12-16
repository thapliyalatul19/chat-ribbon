// Fails if a tracked file, ANY commit message on this branch or ANY tag message carries a tool-credit line,
// or if the licence setup is wrong. Run: node scripts/check-credit.js (also run by npm test and before every push).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
// Patterns are built from pieces so this file does not match itself.
const banned = [
  new RegExp('co-author' + 'ed-by', 'i'),
  new RegExp('generated' + ' with', 'i'),
  new RegExp('built' + ' by (claude|chatgpt|an ai)', 'i'),
  new RegExp('written' + ' by (claude|chatgpt)', 'i'),
  new RegExp('anthropic' + '\\.com', 'i'),
];
const problems = [];

for (const f of git(['ls-files']).split('\n').filter(Boolean)) {
  let text;
  try { text = fs.readFileSync(path.join(root, f), 'latin1'); } catch { continue; }   // deleted, not yet committed
  for (const re of banned) if (re.test(text)) problems.push(`file ${f}: matches ${re}`);
}

// The whole history being released, not only the last commits: a credit line deep in the range still ships.
let log = '';
try { log = git(['log', '--format=%H%x00%B%x01', 'HEAD']); } catch { /* no commits yet */ }
for (const entry of log.split('\x01').filter(s => s.trim())) {
  const [sha, body] = entry.trim().split('\0');
  for (const re of banned) if (re.test(body || '')) problems.push(`commit ${String(sha).slice(0, 7)}: matches ${re}`);
}

let tags = '';
try { tags = git(['for-each-ref', 'refs/tags', '--format=%(refname:short)%00%(objecttype)%00%(contents)%01']); } catch { /* no tags */ }
for (const entry of tags.split('\x01').filter(s => s.trim())) {
  const [name, type, body] = entry.trim().split('\0');
  if (type !== 'tag') continue;   // lightweight tags carry no message
  for (const re of banned) if (re.test(body || '')) problems.push(`tag ${name}: matches ${re}`);
}

let pkg = {};
try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { problems.push('package.json missing or not valid JSON'); }
if (pkg.license !== 'Apache-2.0') problems.push(`package.json license is ${JSON.stringify(pkg.license)}, expected "Apache-2.0"`);
for (const n of ['LICENSE', 'NOTICE']) if (!fs.existsSync(path.join(root, n))) problems.push(`${n} is missing`);

if (problems.length) { console.error('CREDIT CHECK FAILED:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log('credit check passed');
