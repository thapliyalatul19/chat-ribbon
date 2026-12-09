// Fails if any commit on the current branch has a different author or committer than the maintainer,
// or carries a co-author trailer. Run: node scripts/check-authors.js (also run before every push).
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const NAME = 'Atul Thapliyal';
const EMAIL = '88209505+thapliyalatul19@users.noreply.github.com';
const out = execFileSync('git', ['log', '--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B%x1e'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const trailer = new RegExp('^co-author' + 'ed-by:', 'im');
const problems = [];
for (const rec of out.split('\x1e').map(s => s.trim()).filter(Boolean)) {
  const [sha, an, ae, cn, ce, body] = rec.split('\x1f');
  const short = sha.slice(0, 7);
  if (an !== NAME || ae !== EMAIL) problems.push(`${short}: author is ${an} <${ae}>`);
  if (cn !== NAME || ce !== EMAIL) problems.push(`${short}: committer is ${cn} <${ce}>`);
  if (trailer.test(body || '')) problems.push(`${short}: has a co-author trailer`);
}
if (problems.length) { console.error('AUTHOR CHECK FAILED:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log('author check passed (' + out.split('\x1e').filter(s => s.trim()).length + ' commits)');
