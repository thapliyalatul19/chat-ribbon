// The Update button. When a newer build of this extension (name-x.y.z.vsix) sits in the folder named by chatRibbon.update.folder,
// the Ribbon shows "Update to x.y.z" and a status bar item; one click installs it into this VS Code profile and starts it in this
// window at once: the shell swaps the core for the installed one (no window reload, chats keep running).
// Empty folder = off: nothing is scanned. The scanning and install logic is the shared module in lib/shared/update-check.js.
'use strict';
const nodeFs = require('fs');
const path = require('path');
const cfg = require('./config');
const { createUpdateCheck } = require('./shared/update-check');

const SCAN_MS = 60000;
const SHOW_MS = 30000;
const KEY = 'chatRibbon.updateAvailable';
// Order of two versions x.y.z[-tag] (a tagged version is lower than the plain one).
function cmp(a, b) {
  const p = v => { const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(String(v)); return m ? { n: [+m[1], +m[2], +m[3]], tag: m[4] || '' } : { n: [0, 0, 0], tag: '' }; };
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  return x.tag === y.tag ? 0 : !x.tag ? 1 : !y.tag ? -1 : x.tag < y.tag ? -1 : 1;
}
const PACKAGE_FIELDS = ['contributes', 'activationEvents', 'main', 'extensionDependencies'];
const SLOW_HINT = 'To load it the slow way, reload the window.';

// opts: { vscode, packageJSON, log, extensionPath, shellFiles: [relative path], swap(folder, version) -> Promise<{ ok, message }>,
//         fs, setInterval, clearInterval, setTimeout, clearTimeout }
function startUpdates(opts) {
  const { vscode, packageJSON } = opts;
  const fs = opts.fs || nodeFs;
  const setI = opts.setInterval || setInterval, clearI = opts.clearInterval || clearInterval;
  const setT = opts.setTimeout || setTimeout, clearT = opts.clearTimeout || clearTimeout;
  const say = typeof opts.log === 'function' ? opts.log : () => undefined;
  let check = null, timer = null, item = null, shownKey = null;
  let live = packageJSON.version;     // the version whose code runs now: only a newer build is offered
  let hold = null;                    // { text, timer }: the text of an update in progress or just done
  let lastFile = null;

  const setKey = v => {
    if (shownKey === v) return;
    shownKey = v;
    Promise.resolve(vscode.commands.executeCommand('setContext', KEY, v)).catch(() => {});
  };

  function ensureItem() {
    if (!item) {
      item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -100);
      item.command = 'chatRibbon.update';
    }
    return item;
  }

  function show(found) {
    setKey(!!found);
    if (hold) return;
    if (!found) { if (item) item.hide(); return; }
    const it = ensureItem();
    it.text = '$(cloud-download) Ribbon ' + found.version;
    it.tooltip = 'Installs ' + path.basename(found.file) + ' into this VS Code profile and starts it in this window. ' + SLOW_HINT;
    it.show();
  }

  function clearHold() { if (hold) { clearT(hold.timer); hold = null; } }

  // Put a text on the status item. ms = how long it stays (30 s after an update); no ms = until the next text.
  function announce(text, ms) {
    clearHold();
    const it = ensureItem();
    it.text = text;
    it.tooltip = text + ' ' + SLOW_HINT;
    it.show();
    hold = { text, timer: null };
    if (ms) {
      hold.timer = setT(() => { hold = null; scan(); }, ms);
      if (hold.timer && typeof hold.timer.unref === 'function') hold.timer.unref();
    }
  }

  // A build is offered only while it is newer than the version whose code runs now (after an update, that is the new one).
  const newer = found => (found && cmp(found.version, live) > 0 ? found : null);
  const current = () => (check ? newer(check.scan()) : null);

  function scan() {
    try { show(current()); } catch (e) { say('update scan failed: ' + (e && e.message || e)); }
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
      install: f => { lastFile = f; return vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(f)); },
      reload: finish,
      log: say,
    });
    scan();
    timer = setI(scan, SCAN_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function versionOf(file) {
    const base = path.basename(String(file || ''));
    const prefix = packageJSON.name + '-';
    return base.startsWith(prefix) && base.endsWith('.vsix') ? base.slice(prefix.length, base.length - 5) : '';
  }

  // The folder VS Code just installed the build into: a sibling of the running folder named <publisher>.<name>-<version>.
  function installedFolder(version) {
    try {
      if (!opts.extensionPath || !version) return null;
      const parent = path.dirname(opts.extensionPath);
      const want = (packageJSON.publisher + '.' + packageJSON.name + '-' + version).toLowerCase();
      const hit = fs.readdirSync(parent).find(n => n.toLowerCase() === want);
      return hit ? path.join(parent, hit) : null;
    } catch { return null; }
  }

  const bytes = f => { try { return fs.readFileSync(f); } catch { return null; } };
  const fields = f => {
    const b = bytes(f);
    if (!b) return null;
    try { const j = JSON.parse(b.toString('utf8')); return JSON.stringify(PACKAGE_FIELDS.map(k => j[k])); } catch { return null; }
  };

  // Does the new folder differ from the running one in a shell file or in a package.json field the shell depends on?
  function shellChanged(folder) {
    try {
      for (const rel of opts.shellFiles || []) {
        const a = bytes(path.join(opts.extensionPath, rel)), b = bytes(path.join(folder, rel));
        if ((a === null) !== (b === null) || (a && b && !a.equals(b))) return true;
      }
      const a = fields(path.join(opts.extensionPath, 'package.json')), b = fields(path.join(folder, 'package.json'));
      return a !== b;
    } catch { return true; }
  }

  // Runs after the install: swap the core, then say what happened. Never throws (a throw would read as a failed install).
  async function finish() {
    const version = versionOf(lastFile);
    try {
      const folder = installedFolder(version);
      if (!folder || typeof opts.swap !== 'function') {
        live = version || live;
        announce('Version ' + version + ' is installed and starts the next time VS Code opens.', SHOW_MS);
        return;
      }
      const changed = shellChanged(folder);
      const r = await opts.swap(folder, version);
      if (!r || !r.ok) {
        const msg = (r && r.message) || ('Update to ' + version + ' failed to start. The old version keeps running.');
        announce(msg, SHOW_MS);
        vscode.window.showWarningMessage('Chat Ribbon: ' + msg);
        return;
      }
      live = version;
      announce(changed ? 'Updated to ' + version + '. Some changes start the next time VS Code opens.' : 'Updated to ' + version + '.', SHOW_MS);
    } catch (e) {
      say('update failed: ' + (e && e.message || e));
      announce('Update to ' + version + ' failed: ' + (e && e.message || e), SHOW_MS);
    }
  }

  const command = vscode.commands.registerCommand('chatRibbon.update', async () => {
    if (!check) { vscode.window.showWarningMessage('Chat Ribbon: set chatRibbon.update.folder to the folder that holds the new build.'); return undefined; }
    const found = current();
    if (!found) { vscode.window.showWarningMessage('Chat Ribbon update: No newer build.'); scan(); return { ok: false, message: 'No newer build.' }; }
    announce('Updating to ' + found.version + '...');
    const r = await check.apply();
    if (!r.ok) { clearHold(); vscode.window.showWarningMessage('Chat Ribbon update: ' + r.message); }
    scan();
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
      clearHold();
      if (item) { item.dispose(); item = null; }
      for (const d of [command, listener]) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
    },
  };
}

module.exports = { startUpdates, SHOW_MS };
