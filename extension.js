// Chat Ribbon for Claude Code: the shell. It owns every id VS Code holds for this extension (commands, view providers, the update
// status item, the output channel) and the add-on API, and forwards each call to the core (lib/core.js), which does the work.
// The Update button installs a newer build and swaps the core in this same window: no window reload, chats keep running.
// Makes no network requests.
'use strict';
const vscode = require('vscode');
const path = require('path');
const cfg = require('./lib/config');
const addons = require('./lib/api');
const updatehost = require('./lib/update-host');
// The first core. It is loaded here so that one require of this file also gives the tests the classes (RailProvider, DecisionsView).
const firstCore = require('./lib/core');

// Files the shell runs from. When an update changes one of them (or the package.json fields VS Code reads), the new core still
// starts at once, and the notice says that the rest starts the next time VS Code opens.
const SHELL_FILES = ['extension.js', 'lib/update-host.js', 'lib/api.js', 'lib/config.js', 'lib/shared/update-check.js'];
const CORE_ENTRY = path.join('lib', 'core.js');
const COMMAND_IDS = ['chatRibbon.refresh', 'chatRibbon.pickSession', 'chatRibbon.nextPrompt', 'chatRibbon.previousPrompt',
  'chatRibbon.firstPrompt', 'chatRibbon.lastPrompt', 'chatRibbon.goToPrompt'];
const VIEW_IDS = ['chatRibbon.promptRail', 'chatRibbon.decisions', 'chatRibbon.waiting'];

let current = null;      // the shell of the last activate(), for tests

function activate(ctx) {
  const shellRoot = ctx.extensionPath || (ctx.extensionUri && ctx.extensionUri.fsPath) || __dirname;
  const packageJSON = (ctx.extension && ctx.extension.packageJSON) || require('./package.json');
  let out = null;
  const log = line => {
    if (!out) { out = vscode.window.createOutputChannel('Chat Ribbon'); ctx.subscriptions.push(out); }
    out.appendLine(`${new Date().toLocaleTimeString()} ${line}`);
  };
  let core = null, coreRoot = shellRoot;
  const hub = new addons.DecisionHub({ onChange: () => { if (core) core.hubChanged(); }, log });
  const phrases = new addons.PhraseSet();
  const made = addons.createApi({ EventEmitter: vscode.EventEmitter, Disposable: vscode.Disposable, log, hub, phrases,
    onPhrases: () => { if (core) core.phrasesChanged(); } });
  const host = { vscode, context: ctx, extensionUri: ctx.extensionUri, log, hub, phrases, events: made.events,
    ctxKeys: new Map(), views: new Map(), panel: null, liveVersion: null };
  const shellKeys = new Set(SHELL_FILES.map(f => path.join(shellRoot, f)));

  // Forget every module of a folder's core (not the shell's own files), so the next require reads the files again.
  const forget = base => {
    const prefix = base + path.sep;
    for (const k of Object.keys(require.cache)) if (k.startsWith(prefix) && !shellKeys.has(k)) delete require.cache[k];
  };

  function attachViews(next) {
    for (const [id, view] of host.views) { try { next.viewAdded(id, view); } catch (e) { log(`view ${id} not shown by the new core: ${e && e.message || e}`); } }
  }

  // Swap the core for the one in `root` (a folder holding lib/core.js). Returns { ok, message }; never throws.
  function loadCore(root, version) {
    const oldCore = core, oldRoot = coreRoot, oldVersion = host.liveVersion;
    let entry;
    try { entry = require.resolve(path.join(root, CORE_ENTRY)); } catch (e) { return { ok: false, message: `Update to ${version} failed to start: ${e && e.message || e}. The old version keeps running.` }; }
    forget(oldRoot); forget(root);
    try { if (oldCore) oldCore.dispose(); } catch (e) { log('old core did not stop cleanly: ' + (e && e.message || e)); }
    core = null;
    try {
      host.liveVersion = version || null;
      const next = require(entry).start(host);
      core = next; coreRoot = root;
      attachViews(next);
      return { ok: true, message: 'Updated to ' + version + '.' };
    } catch (e) {
      const msg = e && e.message || String(e);
      log(`core ${version} failed to start: ${msg}`);
      host.liveVersion = oldVersion;
      forget(root); forget(oldRoot);
      try {
        core = require(path.join(oldRoot, CORE_ENTRY)).start(host);
        coreRoot = oldRoot;
        attachViews(core);
      } catch (e2) { core = null; log('the old core did not start again: ' + (e2 && e2.message || e2)); }
      return { ok: false, message: `Update to ${version} failed to start: ${msg}. The old version keeps running.` };
    }
  }

  core = firstCore.start(host);
  const subs = ctx.subscriptions;
  for (const id of VIEW_IDS) {
    subs.push(vscode.window.registerWebviewViewProvider(id, {
      resolveWebviewView(view) {
        host.views.set(id, view);
        view.onDidDispose(() => { if (host.views.get(id) === view) host.views.delete(id); });
        if (core) core.viewAdded(id, view);
      },
    }, { webviewOptions: { retainContextWhenHidden: true } }));
  }
  for (const id of COMMAND_IDS) subs.push(vscode.commands.registerCommand(id, (...args) => (core ? core.command(id, ...args) : undefined)));
  subs.push(updatehost.startUpdates({ vscode, packageJSON, log, extensionPath: shellRoot, shellFiles: SHELL_FILES, swap: loadCore }));
  subs.push({ dispose: () => { try { if (core) core.dispose(); } catch { /* already gone */ } core = null; hub.dispose(); } });
  current = { host, loadCore, core: () => core, commandIds: COMMAND_IDS, viewIds: VIEW_IDS };
  return made.api;
}

function deactivate() {}

module.exports = { activate, deactivate, RailProvider: firstCore.RailProvider, DecisionsView: firstCore.DecisionsView,
  currentShell: () => current };   // the last two are exported for tests
