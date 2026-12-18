// A stand-in for the VS Code API, wide enough to run the extension's real activate() and to look at what it did.
// start({ settings, workspace, installed }) loads extension.js fresh, activates it and returns handles for the test.
'use strict';
const path = require('path');
const Module = require('module');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');
const fileUrl = p => 'file:///' + String(p).replace(/\\/g, '/');
const copy = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function fakeView(visible = true) {
  const v = {
    visible, badge: undefined, shown: [], posted: [], receive: null, disposers: [], visibility: [],
    show(preserveFocus) { this.shown.push(preserveFocus); },
    onDidDispose(cb) { this.disposers.push(cb); },
    onDidChangeVisibility(cb) { this.visibility.push(cb); },
    setVisible(on) { this.visible = on; this.visibility.forEach(f => f()); },
    // the last posted message of a type
    last(type) { return [...this.posted].reverse().find(m => m.type === type); },
  };
  v.webview = {
    options: null, html: '', cspSource: '',
    asWebviewUri: u => fileUrl(u.fsPath),
    onDidReceiveMessage: cb => { v.receive = cb; },
    postMessage: m => { v.posted.push(copy(m)); return Promise.resolve(true); },
  };
  return v;
}

// chatTab: false = the Claude Code chat is not in an editor tab (it is in a side bar, or closed).
function start({ settings = {}, workspace, installed = [], chatTab = true, chatLabel = '', globalState, extensionPath } = {}) {
  const log = { regCommands: [], regProviders: [], commands: [], status: [], clipboard: [], info: [], external: [], contexts: {}, output: [], inputBox: [], quickPick: [], warn: [], items: [] };
  const commands = new Map(), providers = new Map(), configListeners = [], tabListeners = [];
  const answers = { inputBox: undefined, quickPick: undefined, info: undefined };
  const user = { 'chatRibbon.scrollChatByPaste': true, ...settings };   // the paste is on by default since 0.3.15; the fake sets it explicitly so each test states what it relies on (the paste-target test covers the default)
  let clip = 'what was on the clipboard';
  const props = pkg.contributes.configuration.properties;
  const sub = () => ({ dispose() {} });

  const vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    TabInputWebview: class { constructor(viewType) { this.viewType = viewType; } },
    Uri: {
      joinPath: (b, ...p) => ({ fsPath: path.join(b.fsPath || b, ...p) }),
      file: p => ({ fsPath: p }),
      parse: s => ({ toString: () => s }),
    },
    workspace: {
      workspaceFolders: workspace ? [{ uri: { fsPath: workspace } }] : [],
      getConfiguration: section => ({
        get: name => { const k = section + '.' + name; return k in user ? user[k] : (props[k] ? props[k].default : undefined); },
        inspect: name => { const k = section + '.' + name; return { key: k, defaultValue: props[k] && props[k].default, globalValue: user[k] }; },
      }),
      onDidChangeConfiguration: cb => { configListeners.push(cb); return sub(); },
    },
    window: {
      tabGroups: {
        activeTabGroup: { activeTab: null, viewColumn: 1 },
        all: [],
        onDidChangeTabs: cb => { tabListeners.push(cb); return sub(); },
        onDidChangeTabGroups: cb => { tabListeners.push(cb); return sub(); },
      },
      registerWebviewViewProvider: (id, p) => { log.regProviders.push(id); providers.set(id, p); return sub(); },
      createOutputChannel: () => ({ appendLine: l => log.output.push(l), dispose() {} }),
      setStatusBarMessage: m => { log.status.push(m); return sub(); },
      showInputBox: async o => { log.inputBox.push(o); return typeof answers.inputBox === 'function' ? answers.inputBox(o) : answers.inputBox; },
      showQuickPick: async items => { log.quickPick.push(items); return answers.quickPick ? answers.quickPick(items) : undefined; },
      showWarningMessage: async (m, ...b) => { log.warn.push({ message: m, buttons: b }); return undefined; },
      createStatusBarItem: (align, priority) => { const it = { align, priority, text: '', tooltip: '', command: undefined, visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() { this.disposed = true; } }; log.items.push(it); return it; },
      showInformationMessage: async (m, ...b) => { log.info.push({ message: m, buttons: b }); return answers.info; },
    },
    commands: {
      registerCommand: (id, fn) => { log.regCommands.push(id); if (commands.has(id)) throw new Error('registered twice: ' + id); commands.set(id, fn); return sub(); },
      executeCommand: async (id, ...args) => {
        log.commands.push({ id, args });
        // answers.setContextGate(args) may return a promise: the key is then set when it resolves, as in VS Code (it is async there).
        if (id === 'setContext') { if (answers.setContextGate) await answers.setContextGate(args); log.contexts[args[0]] = args[1]; }
        if (commands.has(id)) return commands.get(id)(...args);
        return undefined;
      },
    },
    env: {
      clipboard: { readText: async () => clip, writeText: async t => { clip = t; log.clipboard.push(t); } },
      openExternal: async u => { log.external.push(String(u)); return true; },
    },
    extensions: { getExtension: id => (installed.includes(id) ? { id } : undefined) },
  };

  const orig = Module._load;
  Module._load = function (req, ...a) { return req === 'vscode' ? vscode : orig.call(this, req, ...a); };
  let ext;
  try {
    for (const k of Object.keys(require.cache)) if (k === path.join(root, 'extension.js') || k === path.join(root, 'lib', 'core.js')) delete require.cache[k];
    ext = require('../extension.js');
  } finally { Module._load = orig; }

  const groups = vscode.window.tabGroups;
  groups.all = [groups.activeTabGroup];
  if (chatTab) groups.activeTabGroup.activeTab = { label: chatLabel, input: new vscode.TabInputWebview('mainThreadWebview-claudeVSCodePanel') };

  // globalState: pass one object to several starts to share it between "windows" (a Map-like { get, update }).
  const ctx = { extensionUri: { fsPath: root }, subscriptions: [], globalState };
  if (extensionPath) ctx.extensionPath = extensionPath;
  const api = ext.activate(ctx);
  const shell = ext.currentShell();
  // The shell registers one forwarding provider per view id; tests that look into a provider get the real one the current core holds.
  const shellProviders = providers;
  const realProviders = { get: id => { const c = shell.core(); return c && c.providers ? c.providers[id] : undefined; }, has: id => shellProviders.has(id) };

  const views = [];
  return {
    vscode, log, answers, commands, providers: realProviders, shell, ext, ctx, api,
    // Run code that loads a core fresh (require('vscode') is answered by this fake only while this runs).
    // standIn: what require('vscode') answers (default: this fake; a test can pass a decoy to show the core uses the host's api).
    withVscode(fn, standIn) {
      const o = Module._load;
      Module._load = function (req, ...a) { return req === 'vscode' ? (standIn || vscode) : o.call(this, req, ...a); };
      try { return fn(); } finally { Module._load = o; }
    },
    clipboardNow: () => clip,
    // Open a view the way VS Code does the first time it is shown. ready=true also sends what the page sends first.
    open(id, { visible = true, ready = true } = {}) {
      const view = fakeView(visible);
      views.push(view);
      shellProviders.get(id).resolveWebviewView(view);
      if (ready) view.receive({ type: 'ready' });
      return view;
    },
    run: (id, ...a) => { if (!commands.has(id)) throw new Error('command not registered: ' + id); return commands.get(id)(...a); },
    set(key, value) {
      user[key] = value;
      configListeners.forEach(f => f({ affectsConfiguration: k => k === key }));
    },
    focusTab(label, viewType = 'mainThreadWebview-claudeVSCodePanel') {
      vscode.window.tabGroups.activeTabGroup.activeTab = { label, input: new vscode.TabInputWebview(viewType) };
      tabListeners.forEach(f => f());
    },
    dispose() {
      views.forEach(v => v.disposers.forEach(f => f()));
      ctx.subscriptions.forEach(s => s && s.dispose && s.dispose());
    },
  };
}

// A globalState stand-in shared by several fake windows.
function fakeGlobalState() { const m = new Map(); return { get: k => m.get(k), update: async (k, v) => { m.set(k, v); } }; }

module.exports = { start, fakeView, fakeGlobalState, root, fileUrl };
