// The Ribbon view header shows the installed version, read at run time from the extension's own package file.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const synthetic = require('./synthetic');
const fake = require('./fake-vscode');
const pkg = require('../package.json');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-ver-'));
const workspace = path.join(tmp, 'ws'); fs.mkdirSync(workspace);
const data = synthetic.build({ root: path.join(tmp, 'projects'), workspace });
const h = fake.start({ workspace, chatLabel: synthetic.TITLE, settings: { 'chatRibbon.projectsDir': data.root, 'chatRibbon.decisionFile': data.decisionFile } });
let bad = null;
try {
  // A version that is not the real one proves the text is read at run time, not typed into the code.
  h.ctx.extension = { packageJSON: { version: '9.8.7-test' } };
  const v = h.open('chatRibbon.promptRail');
  // The description is the version, then the two counts ("decisions N · waiting M").
  if (!/^v9\.8\.7-test · decisions \d+ · waiting \d+$/.test(v.description || '')) throw new Error('view description: got ' + JSON.stringify(v.description) + ', wanted "v9.8.7-test · decisions N · waiting M"');
  // With no package data the view still opens and shows no version.
  h.ctx.extension = undefined;
  const w = h.open('chatRibbon.promptRail');
  if (/\bv\d/.test(w.description || '')) throw new Error('no package data, yet a version was shown: ' + JSON.stringify(w.description));
  if (!/^\d+\.\d+\.\d+/.test(pkg.version)) throw new Error('package version is not a version: ' + pkg.version);
} catch (e) { bad = e; }
finally { h.dispose(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a watcher may still hold it */ } }
if (bad) { console.log('FAIL view shows the installed version\n       ' + bad.message); process.exit(1); }
console.log('ok   view shows the installed version');
process.exit(0);
