// The Update button. When a newer build of this extension (name-x.y.z.vsix) sits in the folder named by chatRibbon.update.folder,
// the Ribbon shows "Update to x.y.z" and a status bar item; one click installs it into this VS Code profile and reloads this window.
// Empty folder = off: nothing is scanned. The scanning and install logic is the shared module in lib/shared/update-check.js.
'use strict';
const path = require('path');
const cfg = require('./config');
const { createUpdateCheck } = require('./shared/update-check');

const SCAN_MS = 60000;
const KEY = 'chatRibbon.updateAvailable';

function startUpdates({ vscode, packageJSON, log, setInterval: setIv, clearInterval: clearIv }) {
  const setI = setIv || setInterval, clearI = clearIv || clearInterval;
  const say = typeof log === 'function' ? log : () => undefined;
  let check = null, timer = null, item = null, shownKey = null;

  const setKey = v => {
    if (shownKey === v) return;
    shownKey = v;
    Promise.resolve(vscode.commands.executeCommand('setContext', KEY, v)).catch(() => {});
  };

  function show(found) {
    setKey(!!found);
    if (!found) { if (item) item.hide(); return; }
    if (!item) {
      item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -100);
      item.command = 'chatRibbon.update';
    }
    item.text = '$(cloud-download) Ribbon ' + found.version;
    item.tooltip = 'Installs ' + path.basename(found.file) + ' into this VS Code profile and reloads this window.';
    item.show();
  }

  function scan() {
    try { show(check ? check.scan() : null); } catch (e) { say('update scan failed: ' + (e && e.message || e)); }
  }

  function configure() {
    if (timer) { clearI(timer); timer = null; }
    const folder = cfg.getSetting(vscode, 'update.folder');
    check = null;
    if (typeof folder !== 'string' || !folder.trim()) { show(null); return; }
    check = createUpdateCheck({
      name: packageJSON.name,
      currentVersion: packageJSON.version,
      folder: folder.trim(),
      allowPrerelease: cfg.getSetting(vscode, 'update.allowPrerelease') === true,
      install: f => vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(f)),
      reload: () => vscode.commands.executeCommand('workbench.action.reloadWindow'),
      log: say,
    });
    scan();
    timer = setI(scan, SCAN_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  const command = vscode.commands.registerCommand('chatRibbon.update', async () => {
    if (!check) { vscode.window.showWarningMessage('Chat Ribbon: set chatRibbon.update.folder to the folder that holds the new build.'); return undefined; }
    const r = await check.apply();
    if (!r.ok) { vscode.window.showWarningMessage('Chat Ribbon update: ' + r.message); scan(); }
    return r;
  });
  const listener = vscode.workspace.onDidChangeConfiguration(e => {
    if (cfg.affects(e, 'update.folder') || cfg.affects(e, 'update.allowPrerelease')) configure();
  });

  setKey(false);
  configure();

  return {
    dispose() {
      if (timer) { clearI(timer); timer = null; }
      if (item) { item.dispose(); item = null; }
      for (const d of [command, listener]) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
    },
  };
}

module.exports = { startUpdates };
