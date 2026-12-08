// Chat Ribbon for Claude Code. Reads Claude Code session transcripts from disk and
// shows your prompts, the first line of each reply and open questions. Makes no network requests.
'use strict';
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const rail = require('./lib/rail');
const actions = require('./lib/actions');
const cfg = require('./lib/config');
const decisionfile = require('./lib/decisionfile');
const details = require('./lib/details');
const navhost = require('./lib/nav-host');
const waitinghost = require('./lib/waiting-host');
const foreignViews = require('./lib/foreign-views');
const signal = require('./lib/decision-signal');
const { Reveal } = require('./lib/decision-reveal');

function projectsRoot() {
  const c = cfg.getSetting(vscode, 'projectsDir');
  return c && c.trim() ? c.trim() : path.join(os.homedir(), '.claude', 'projects');
}

// The decision file (docs/decision-file-format.md). Empty setting = the Open decisions view is hidden.
function decisionFile() {
  const c = cfg.getSetting(vscode, 'decisionFile');
  return c && String(c).trim() ? String(c).trim() : '';
}

// Project dirs for the open workspace folders (case-insensitive: both C-- and c-- exist).
function workspaceDirs() {
  const root = projectsRoot();
  let all = [];
  try { all = fs.readdirSync(root); } catch { return []; }
  const want = (vscode.workspace.workspaceFolders || []).map(f => rail.projectDirName(f.uri.fsPath).toLowerCase());
  const hit = all.filter(n => want.includes(n.toLowerCase())).map(n => path.join(root, n));
  return hit.length ? hit : all.map(n => path.join(root, n));
}

class RailProvider {
  constructor(ctx) {
    this.ctx = ctx;
    this.view = null;
    this.pinned = null;          // a file you picked; null = follow the newest session
    this.watcher = null;
    this.watchedFile = null;
    this.timer = null;
    this.nav = new navhost.NavController({
      vscode,
      jump: text => actions.jump(vscode, text, l => this.log(l)),
      // A key can be pressed while the ribbon is closed or was never opened: read the chat now.
      getData: () => {
        if (!this.view || !this.view.visible) this.refresh(false, true);
        return this.lastMsg && this.lastMsg.data ? { file: this.lastMsg.file, prompts: this.lastMsg.data.prompts } : null;
      },
      postSelect: (index, file) => { if (this.view) this.view.webview.postMessage({ type: 'select', index, file }); },
      log: l => this.log(l),
    });
  }

  resolveWebviewView(view) {
    this.view = view;
    this.setHtml();
    view.webview.onDidReceiveMessage(m => this.onMessage(m));
    view.onDidDispose(() => { this.stop(); this.view = null; });
    view.onDidChangeVisibility(() => { if (view.visible) this.refresh(); });
    // The newest session can change (a new window, a /clear): re-check every 5 s.
    this.timer = setInterval(() => { this.applyDecisions(); if (!this.pinned && view.visible) this.refresh(true); }, 5000);
    this.watchDecisions();
    this.refresh();
  }

  stop() {
    if (this.watcher) { this.watcher.close(); this.watcher = null; }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.dWatcher) { this.dWatcher.close(); this.dWatcher = null; }
  }

  setHtml() {
    const root = this.ctx.extensionUri;
    this.view.webview.options = { enableScripts: true, localResourceRoots: [root] };
    this.view.webview.html = this.html(this.view.webview, root);
  }

  // Follow the chat tab you focus. VS Code exposes the active tab's label; a Claude chat tab's
  // label is the session's title (a /rename, or the auto title), which the transcript records.
  onActiveTab() {
    const tab = vscode.window.tabGroups.activeTabGroup && vscode.window.tabGroups.activeTabGroup.activeTab;
    if (!tab || !(tab.input instanceof vscode.TabInputWebview)) return;
    const label = String(tab.label || '').trim();
    this.log(`active webview tab: label="${label}" viewType="${tab.input.viewType}"`);
    if (!label) return;
    const sessions = rail.listSessions(workspaceDirs(), 40);
    const hit = rail.matchTab(label, sessions, s => [this.titleOf(s)]);
    if (!hit) { this.log(`  no session titled "${label}" — staying on current`); return; }
    if (hit.file === this.focusFile) return;
    this.focusFile = hit.file;
    this.log(`  -> ${path.basename(hit.file)}`);
    this.watchedFile = null;
    this.refresh();
  }

  labelOf(s) {
    const named = this.titleOf(s);
    if (named) return named;
    this.firsts = this.firsts || new Map();
    if (!this.firsts.get(s.file)) this.firsts.set(s.file, rail.firstPrompt(s.file));   // a found first prompt never changes; retry while none
    const fp = (this.firsts.get(s.file) || "").replace(/<\/?pasted_content[^>]*>/g, "").trim();
    return fp ? '“' + (fp.length > 40 ? fp.slice(0, 39) + '…' : fp) + '”' : null;
  }

  titleOf(s) {
    this.titles = this.titles || new Map();
    let c = this.titles.get(s.file);
    if (!c || c.mtime !== s.mtime) { c = { mtime: s.mtime, title: rail.sessionTitle(s.file) }; this.titles.set(s.file, c); }
    return c.title;
  }

  log(line) {
    if (!this.out) this.out = vscode.window.createOutputChannel('Chat Ribbon');
    this.out.appendLine(`${new Date().toLocaleTimeString()} ${line}`);
  }

  currentFile(sessions) {
    if (this.pinned && fs.existsSync(this.pinned)) return this.pinned;
    // The chat tab you last focused wins over "newest", until a different tab is focused.
    if (this.focusFile && fs.existsSync(this.focusFile)) return this.focusFile;
    if (!sessions.length) return null;
    // Several windows write at once; switch away from the followed session only once it has
    // been idle 2 minutes, so the rail does not flip between live windows.
    const cur = this.autoFile && sessions.find(s => s.file === this.autoFile);
    if (!cur || Date.now() - cur.mtime > 120000) this.autoFile = sessions[0].file;
    return this.autoFile;
  }

  watch(file) {
    if (this.watchedFile === file) return;
    if (this.watcher) this.watcher.close();
    this.watchedFile = file;
    let t = null;
    try {
      this.watcher = fs.watch(file, () => { clearTimeout(t); t = setTimeout(() => this.refresh(), 400); });
    } catch { this.watcher = null; }
  }

  // load = read the chat even with no ribbon view (the keyboard commands need it).
  refresh(quiet, load) {
    if (!this.view && !load) return;
    const t0 = Date.now();
    const sessions = rail.listSessions(workspaceDirs(), 40);
    const file = this.currentFile(sessions);
    if (quiet && file === this.watchedFile) return;
    // A transcript that did not change (size + mtime, same options) is not parsed again; the last parse is posted as is.
    let sig = null;
    try { const st = fs.statSync(file); sig = [file, st.size, st.mtimeMs, cfg.getSetting(vscode, 'followClear')].join('|'); } catch { sig = null; }
    if (sig && sig === this.parsedSig && this.lastMsg && this.lastMsg.file === file && this.lastMsg.pinned === !!this.pinned) { this.applyDecisions(true); return; }
    this.parsedSig = sig;
    let data = { files: [], prompts: [], open: [], title: null };
    let error = null;
    if (file) {
      try {
        const follow = cfg.getSetting(vscode, 'followClear');
        data = follow ? rail.sitting(file) : { ...rail.parseFile(file), files: [file] };
      } catch (e) { error = String(e && e.message || e); }
      this.watch(file);
    }
    // Titles cost a whole-file read; titleOf re-reads only files that changed.
    const list = sessions.map(s => ({ file: s.file, id: s.id, mtime: s.mtime, bytes: s.bytes, title: this.labelOf(s) }));
    // The header shows the same label as the session list.
    const curS = file && (sessions.find(s => s.file === file) || { file, id: path.basename(file, '.jsonl') });
    if (curS && !data.title) data.title = this.labelOf(curS);
    this.lastMsg = { type: 'data', sessions: list, file, pinned: !!this.pinned, data, error, ms: Date.now() - t0 };
    this.applyDecisions(true);
  }

  // The "Waiting on you" bar reads the decision file (if the setting names one). Posted again only when its open list changed.
  watchDecisions() {
    const f = decisionFile();
    if (!f) return;
    let t = null;
    try { this.dWatcher = fs.watch(f, () => { clearTimeout(t); t = setTimeout(() => this.applyDecisions(), 400); }); } catch { this.dWatcher = null; }
  }

  restartDecisionWatch() {
    if (this.dWatcher) { this.dWatcher.close(); this.dWatcher = null; }
    this.watchDecisions();
  }

  applyDecisions(force) {
    if (!this.view || !this.lastMsg) return;
    const f = decisionFile();
    const bar = f ? decisionfile.buildBar(decisionfile.readFile(f).records, Date.now()) : null;
    const sig = decisionfile.signature(bar) + '|' + (f ? 1 : 0) + '|' + this.runningFlag();
    if (!force && sig === this.lastSig) return;
    this.lastSig = sig;
    this.lastMsg = { ...this.lastMsg, ledger: bar };
    this.view.webview.postMessage(this.presented());
  }

  // The message as the webview gets it: details decided now (a turn that stopped being written is no longer "running"),
  // paths made relative to the workspace folders, and the selected prompt of the navigation commands.
  presented() {
    const m = this.lastMsg;
    if (!m || !m.data || !m.data.prompts) return m;
    const mtimes = {};
    for (const f of (m.data.files || [m.file])) { try { mtimes[f] = fs.statSync(f).mtimeMs; } catch { /* gone */ } }
    const folders = (vscode.workspace.workspaceFolders || []).map(x => x.uri.fsPath);
    return { ...m, sel: this.nav.selectedFor(m.file), data: { ...m.data, prompts: details.present(m.data.prompts, { folders, now: Date.now(), mtimes }) } };
  }

  runningFlag() {
    const p = this.presented();
    const ps = p && p.data && p.data.prompts;
    return ps && ps.length && ps[ps.length - 1].details && ps[ps.length - 1].details.end === 'running' ? 1 : 0;
  }

  // An answer typed or clicked in the rail's bar takes the same path as the Open decisions view.
  answerDecision(m) {
    const out = decisionfile.answer(decisionFile(), String(m.id), m.text);
    if (this.view) this.view.webview.postMessage({ type: 'result', id: m.id, saved: out.saved, sentAt: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), message: out.message });
    this.applyDecisions(true);
    shared.decisions && shared.decisions.refresh();
  }

  async onMessage(m) {
    if (m.type === 'ready') return this.refresh();
    if (m.type === 'refresh') return this.refresh();
    if (m.type === 'navKey' && Object.values(navhost.COMMANDS).some(([op]) => op === m.op)) return this.nav.run(m.op);
    if (m.type === 'navSelect') return this.nav.select(m.index, this.lastMsg && this.lastMsg.file);
    // An answer click in the Waiting on you bar has its own message type, so any decision id (even one shaped like 3:1) is accepted.
    if (m.type === 'answerDecision' && m.id != null && m.text != null && String(m.id) !== '') return this.answerDecision(m);
    if (m.type === 'pick') { this.pinned = m.file || null; this.focusFile = null; this.watchedFile = null; return this.refresh(); }
    // Everything else (copy, option clicks) lives in lib/actions.js.
    try {
      await actions.handle(m, { vscode, log: l => this.log(l), post: x => this.view && this.view.webview.postMessage(x) });
    } catch (e) { this.log(`action ${m.type} failed: ${e && e.message || e}`); }
  }

  html(webview, root) {
    const media = vscode.Uri.joinPath(root, 'media');
    const script = n => webview.asWebviewUri(vscode.Uri.joinPath(media, n));
    const js = script('rail.js');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'rail.css'));
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}"><title>Ribbon</title></head>
<body>
<header>
  <div class="top">
    <div class="who"><span id="live" class="live"></span><div><div id="title"></div><div id="meta"></div></div></div>
  </div>
  <div class="tools">
    <select id="session" title="Session (newest first)"></select>
    <input id="filter" type="search" placeholder="Search">
  </div>
</header>
<section id="ledger"></section>
<section id="pins"></section>
<main id="rail"></main>
<script nonce="${nonce}" src="${script('hp-core.js')}"></script>
<script nonce="${nonce}" src="${script('nav.js')}"></script>
<script nonce="${nonce}" src="${script('search.js')}"></script>
<script nonce="${nonce}" src="${script('details.js')}"></script>
<script nonce="${nonce}" src="${js}"></script>
</body></html>`;
  }
}

// ---- Open decisions view: one card at a time from the decision file. Hidden until chatRibbon.decisionFile names a file. ----
const shared = { decisions: null, reveal: null };

class DecisionsView {
  constructor(ctx) { this.ctx = ctx; this.view = null; this.timer = null; this.watcher = null; this.watched = null; }

  resolveWebviewView(view) {
    this.view = view;
    const w = view.webview, media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    w.options = { enableScripts: true, localResourceRoots: [this.ctx.extensionUri] };
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    w.html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(media, 'decisions.css'))}"><title>Open decisions</title></head>
<body><div id="root"></div><script nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(media, 'decisions.js'))}"></script></body></html>`;
    w.onDidReceiveMessage(m => this.onMessage(m));
    view.onDidDispose(() => this.stop());
    view.onDidChangeVisibility(() => { if (view.visible) this.refresh(); });
    this.timer = setInterval(() => this.refresh(), 5000);
  }

  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; if (this.watcher) this.watcher.close(); this.watcher = null; this.watched = null; }

  watch(f) {
    if (this.watched === f) return;
    if (this.watcher) this.watcher.close();
    this.watcher = null; this.watched = f;
    let t = null;
    if (f) try { this.watcher = fs.watch(f, () => { clearTimeout(t); t = setTimeout(() => this.refresh(), 400); }); } catch { this.watcher = null; }
  }

  refresh() {
    if (!this.view) return;
    const f = decisionFile();
    this.watch(f);
    const r = decisionfile.readFile(f);
    const open = decisionfile.openList(r.records);
    this.view.badge = open.length ? { value: open.length, tooltip: open.length + ' open question(s)' } : undefined;
    const now = Date.now(), tmo = cfg.getSetting(vscode, 'answerReadTimeoutMinutes');
    const done = decisionfile.doneList(r.records).map(d => ({ ...d, delivery: signal.deliveryOf(d, now, tmo) }));
    if (this.view.visible) this.view.webview.postMessage({ type: 'data', file: f, error: r.error, open, done });
    if (shared.reveal) shared.reveal.check();
  }

  onMessage(m) {
    if (m.type === 'ready') return this.refresh();
    if (m.type !== 'answer') return;
    const out = decisionfile.answer(decisionFile(), String(m.id), m.text);
    this.view.webview.postMessage({ type: 'result', id: m.id, saved: out.saved, message: out.message });
    this.refresh();
    shared.rail && shared.rail.applyDecisions(true);
  }
}

function setDecisionContext() {
  void vscode.commands.executeCommand('setContext', 'chatRibbon.hasDecisionFile', !!decisionFile());
}

function activate(ctx) {
  const provider = new RailProvider(ctx);
  const decisions = new DecisionsView(ctx);
  shared.rail = provider; shared.decisions = decisions;
  shared.reveal = new Reveal({ vscode, getFile: decisionFile, getView: () => decisions.view, log: l => provider.log(l),
    enabled: () => cfg.getSetting(vscode, 'autoRevealDecisions') !== false });
  // Look at the file every 5 s even when the Open decisions view has never been opened this session.
  const revealTimer = setInterval(() => { try { shared.reveal.check(); } catch { /* unreadable file: try again later */ } }, 5000);
  setDecisionContext();
  const waitingView = new waitinghost.WaitingView({ vscode, extensionUri: ctx.extensionUri, projectsRoot, log: l => provider.log(l) });
  if (cfg.getSetting(vscode, 'waitingAlert') === true) waitingView.start();
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider('chatRibbon.waiting', waitingView, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.workspace.onDidChangeConfiguration(e => { if (cfg.affects(e, 'waitingAlert') && cfg.getSetting(vscode, 'waitingAlert') === true) waitingView.start(); }),
    { dispose: () => waitingView.stop() },
    vscode.window.registerWebviewViewProvider('chatRibbon.decisions', decisions, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.workspace.onDidChangeConfiguration(e => { if (cfg.affects(e, 'decisionFile')) { setDecisionContext(); provider.restartDecisionWatch(); provider.applyDecisions(true); decisions.refresh(); } }),
    { dispose: () => decisions.stop() },
    { dispose: () => clearInterval(revealTimer) },
    vscode.window.registerWebviewViewProvider('chatRibbon.promptRail', provider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.tabGroups.onDidChangeTabs(() => provider.onActiveTab()),
    vscode.window.tabGroups.onDidChangeTabGroups(() => provider.onActiveTab()),
    vscode.commands.registerCommand('chatRibbon.refresh', () => provider.refresh()),
    vscode.commands.registerCommand('chatRibbon.pickSession', async () => {
      const s = rail.listSessions(workspaceDirs(), 40);
      const pick = await vscode.window.showQuickPick(
        [{ label: 'Newest session (follow)', file: null }].concat(s.map(x => ({
          label: rail.sessionTitle(x.file) || x.id.slice(0, 8),
          description: new Date(x.mtime).toLocaleString() + ' · ' + Math.round(x.bytes / 1024) + ' KB', file: x.file }))));
      if (pick) provider.onMessage({ type: 'pick', file: pick.file });
    }),
    { dispose: () => provider.stop() });
  navhost.register(vscode, provider.nav, ctx.subscriptions);
  foreignViews.register(vscode, ctx.subscriptions);
}

function deactivate() {}

module.exports = { activate, deactivate, RailProvider, DecisionsView };   // exported for tests
