// The Update button: the shared module is an unchanged copy, and startUpdates shows "Update to x.y.z" (context key, status item)
// only when a newer build of this extension is in the named folder; the command installs it and starts it at once. No real install.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { startUpdates } = require('../lib/update-host');
const fake = require('./fake-vscode');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

// ---- the copy matches its recorded hash ----
const js = path.join(__dirname, '..', 'lib', 'shared', 'update-check.js');
const want = fs.readFileSync(path.join(__dirname, '..', 'lib', 'shared', 'update-check.sha256'), 'utf8').trim().split(/\s+/)[0];
ok('shared update-check.js bytes match update-check.sha256', crypto.createHash('sha256').update(fs.readFileSync(js)).digest('hex') === want);

// ---- a small fake of the parts startUpdates uses ----
function world(settings, opts = {}) {
  const w = { cmds: [], contexts: {}, warn: [], items: [], handlers: new Map(), listeners: [], timers: [], cleared: [], user: { ...settings } };
  w.vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    Uri: { file: p => ({ fsPath: p }) },
    workspace: {
      getConfiguration: () => ({ get: n => w.user['chatRibbon.' + n], inspect: n => ({ defaultValue: undefined, globalValue: w.user['chatRibbon.' + n] }) }),
      onDidChangeConfiguration: cb => { w.listeners.push(cb); return { dispose() {} }; },
    },
    window: {
      showWarningMessage: async m => { w.warn.push(m); },
      createStatusBarItem: (a, p) => { const it = { align: a, priority: p, text: '', tooltip: '', visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() { this.gone = true; } }; w.items.push(it); return it; },
    },
    commands: {
      registerCommand: (id, fn) => { w.handlers.set(id, fn); return { dispose() {} }; },
      executeCommand: async (id, ...a) => {
        w.cmds.push({ id, a });
        if (id === 'setContext') w.contexts[a[0]] = a[1];
        if (id === 'workbench.extensions.installExtension' && opts.installFails) throw new Error('install refused');
      },
    },
  };
  w.start = () => startUpdates({ vscode: w.vscode, packageJSON: { name: 'chat-ribbon', version: '0.3.4' }, log: () => {},
    setInterval: (f, ms) => { const t = { f, ms }; w.timers.push(t); return t; }, clearInterval: t => w.cleared.push(t) });
  return w;
}
const folder = files => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-')); files.forEach(f => fs.writeFileSync(path.join(d, f), 'x')); return d; };
const tick = () => new Promise(r => setImmediate(r));

(async () => {
  // folder empty
  let w = world({ 'chatRibbon.update.folder': '' });
  let d = w.start();
  ok('folder empty: no timer, key false, no status item', w.timers.length === 0 && w.contexts['chatRibbon.updateAvailable'] === false && w.items.every(i => !i.visible));
  d.dispose();

  // newer build
  let dir = folder(['chat-ribbon-0.3.9.vsix']);
  w = world({ 'chatRibbon.update.folder': dir });
  d = w.start();
  const it = w.items[0];
  ok('newer chat-ribbon-0.3.9.vsix: key true, item shows 0.3.9', w.contexts['chatRibbon.updateAvailable'] === true && it && it.visible && it.text.includes('0.3.9') && it.text.startsWith('$(cloud-download) Ribbon '), it && it.text);
  ok('status item: right, low priority, command chatRibbon.update, tooltip names the file', it.align === 2 && it.priority < 0 && it.command === 'chatRibbon.update' && it.tooltip === 'Installs chat-ribbon-0.3.9.vsix into this VS Code profile and starts it in this window. To load it the slow way, reload the window.', it.tooltip);
  ok('a 60 s timer runs the scan', w.timers.length === 1 && w.timers[0].ms === 60000);
  await w.handlers.get('chatRibbon.update')(); await tick();
  const ids = w.cmds.map(c => c.id).filter(i => i !== 'setContext');
  ok('command: installExtension with that file, and no window reload', ids.join() === 'workbench.extensions.installExtension' && w.cmds.find(c => c.id === 'workbench.extensions.installExtension').a[0].fsPath === path.join(dir, 'chat-ribbon-0.3.9.vsix'));
  d.dispose();
  ok('dispose clears the timer and removes the item', w.cleared.length === 1 && w.cleared[0] === w.timers[0] && it.gone === true);

  // decoys
  dir = folder(['chat-ribbon-old-1.0.0.vsix', 'other-9.0.0.vsix', 'chat-ribbon-0.3.4.vsix', 'chat-ribbon-0.3.3.vsix', 'chat-ribbon-0.4.0-beta.1.vsix']);
  w = world({ 'chatRibbon.update.folder': dir });
  d = w.start();
  ok('decoy names, same, older and prerelease builds: nothing offered', w.contexts['chatRibbon.updateAvailable'] === false && w.items.every(i => !i.visible));
  w.user['chatRibbon.update.allowPrerelease'] = true;
  w.listeners.forEach(f => f({ affectsConfiguration: k => k === 'chatRibbon.update.allowPrerelease' }));
  ok('allowPrerelease on (setting change): the beta is offered and the old timer was cleared', w.contexts['chatRibbon.updateAvailable'] === true && w.items[0].text.includes('0.4.0-beta.1') && w.cleared.length === 1);
  d.dispose();

  // install rejects
  dir = folder(['chat-ribbon-0.3.9.vsix']);
  w = world({ 'chatRibbon.update.folder': dir }, { installFails: true });
  d = w.start();
  await w.handlers.get('chatRibbon.update')(); await tick();
  ok('install rejects: a warning with the message, no reload', w.warn.length === 1 && /install refused/.test(w.warn[0]) && !w.cmds.some(c => c.id === 'workbench.action.reloadWindow'), JSON.stringify(w.warn));
  d.dispose();

  // folder set later by a settings change
  w = world({});
  d = w.start();
  dir = folder(['chat-ribbon-1.0.0.vsix']);
  w.user['chatRibbon.update.folder'] = dir;
  w.listeners.forEach(f => f({ affectsConfiguration: k => k === 'chatRibbon.update.folder' }));
  ok('setting the folder later starts the scan at once', w.contexts['chatRibbon.updateAvailable'] === true && w.timers.length === 1);
  d.dispose();

  // through the real activation
  const h = fake.start({ settings: { 'chatRibbon.update.folder': folder(['chat-ribbon-9.9.9.vsix']) } });
  ok('activation: the key is true and the command is registered', h.log.contexts['chatRibbon.updateAvailable'] === true && h.commands.has('chatRibbon.update') && h.log.items.some(i => i.visible && i.text.includes('9.9.9')));
  h.dispose();
  const h2 = fake.start({});
  ok('activation with the folder empty: key false, no item shown', h2.log.contexts['chatRibbon.updateAvailable'] === false && h2.log.items.every(i => !i.visible));
  h2.dispose();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
