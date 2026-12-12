// Builds the real rail page (the html extension.js produces) with the real media/rail.js and media/rail.css inlined,
// so a browser test runs the shipped code. `vscode` is a stub; nothing here needs VS Code.
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(f, 'utf8');
const fileUrl = p => 'file:///' + String(p).replace(/\\/g, '/');

function loadExtension() {
  const orig = Module._load;
  const vscode = { Uri: { joinPath: (b, ...p) => ({ fsPath: path.join(b.fsPath || b, ...p) }), file: p => ({ fsPath: p }) }, workspace: { getConfiguration: () => ({ get: () => '' }) }, window: {}, commands: {} };
  Module._load = function (req, ...a) { return req === 'vscode' ? vscode : orig.call(this, req, ...a); };
  try { delete require.cache[require.resolve('../extension.js')]; delete require.cache[require.resolve('../lib/core.js')]; return require('../extension.js'); } finally { Module._load = orig; }
}

// opts: { js, css, after }  (js/css default to the shipped files; `after` is a script run once rail.js is loaded)
function railPage(opts) {
  const ext = loadExtension();
  const webview = { cspSource: '', asWebviewUri: u => fileUrl(u.fsPath) };
  let html = ext.RailProvider.prototype.html.call({}, webview, { fsPath: root });
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
  html = html.replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + read(path.join(root, 'tests/fixtures/theme.css')) + '\n' + read(opts.css || path.join(root, 'media/rail.css')) + '</style>');
  const stub = '<script>window.__posted=[];window.acquireVsCodeApi=()=>({getState:()=>({}),setState(){},postMessage(m){window.__posted.push(m)}});</script>';
  // Every <script src> is inlined from media/ (opts.js replaces rail.js; opts.skip names modules to leave out; opts.mods replaces a module's file).
  let first = true;
  html = html.replace(/<script nonce="[^"]*" src="([^"]*)"><\/script>/g, (all, src) => {
    const name = decodeURIComponent(src).split('/').pop();
    if ((opts.skip || []).includes(name)) return '';
    const file = name === 'rail.js' ? (opts.js || path.join(root, 'media/rail.js')) : ((opts.mods || {})[name] || path.join(root, 'media', name));
    const pre = first ? stub : ''; first = false;
    const post = name === 'rail.js' ? '<script>' + (opts.after || '') + '</script>' : '';
    return pre + '<script>' + read(file) + '</script>' + post;
  });
  return html.replace('</body>', '<pre id="out"></pre></body>');
}

module.exports = { railPage, loadExtension, root, fileUrl };
