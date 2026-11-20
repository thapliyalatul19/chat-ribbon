// Prompt Rail for Claude Code (unofficial). Reads Claude Code session transcripts from disk and
// shows your prompts, the first line of each reply and open questions. Makes no network requests.
'use strict';
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const rail = require('./lib/rail');
const actions = require('./lib/actions');

function projectsRoot() {
  const c = vscode.workspace.getConfiguration('housePanel').get('projectsDir');
  return c && c.trim() ? c.trim() : path.join(os.homedir(), '.claude', 'projects');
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
  }

  resolveWebviewView(view) {
    this.view = view;
    this.setHtml();
    view.webview.onDidReceiveMessage(m => this.onMessage(m));
    view.onDidDispose(() => this.stop());
    view.onDidChangeVisibility(() => { if (view.visible) this.refresh(); });
    // The newest session can change (a new window, a /clear): re-check every 5 s.
    this.timer = setInterval(() => { if (!this.pinned && view.visible) this.refresh(true); }, 5000);
    this.refresh();
  }

  stop() {
    if (this.watcher) { this.watcher.close(); this.watcher = null; }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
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
    if (!this.out) this.out = vscode.window.createOutputChannel('House Panel');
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

  refresh(quiet) {
    if (!this.view) return;
    const t0 = Date.now();
    const sessions = rail.listSessions(workspaceDirs(), 40);
    const file = this.currentFile(sessions);
    if (quiet && file === this.watchedFile) return;
    let data = { files: [], prompts: [], open: [], title: null };
    let error = null;
    if (file) {
      try {
        const follow = vscode.workspace.getConfiguration('housePanel').get('followClear');
        data = follow ? rail.sitting(file) : { ...rail.parseFile(file), files: [file] };
      } catch (e) { error = String(e && e.message || e); }
      this.watch(file);
    }
    // Titles cost a whole-file read; titleOf re-reads only files that changed.
    const list = sessions.map(s => ({ file: s.file, id: s.id, mtime: s.mtime, bytes: s.bytes, title: this.labelOf(s) }));
    // The header shows the same label as the session list.
    const curS = file && (sessions.find(s => s.file === file) || { file, id: path.basename(file, '.jsonl') });
    if (curS && !data.title) data.title = this.labelOf(curS);
    this.view.webview.postMessage({ type: 'data', sessions: list, file, pinned: !!this.pinned,
      data, error, ms: Date.now() - t0 });
  }

  async onMessage(m) {
    if (m.type === 'ready') return this.refresh();
    if (m.type === 'refresh') return this.refresh();
    if (m.type === 'pick') { this.pinned = m.file || null; this.focusFile = null; this.watchedFile = null; return this.refresh(); }
    // Everything else (copy, option clicks) lives in lib/actions.js.
    try {
      await actions.handle(m, { vscode, log: l => this.log(l), post: x => this.view && this.view.webview.postMessage(x) });
    } catch (e) { this.log(`action ${m.type} failed: ${e && e.message || e}`); }
  }

  html(webview, root) {
    const media = vscode.Uri.joinPath(root, 'media');
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'rail.js'));
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'rail.css'));
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}"><title>Prompt rail</title></head>
<body>
<header>
  <div class="top">
    <div class="who"><span id="live" class="live"></span><div><div id="title"></div><div id="meta"></div></div></div>
  </div>
  <div class="tools">
    <select id="session" title="Session (newest first)"></select>
    <input id="filter" type="search" placeholder="Search messages">
  </div>
</header>
<section id="pins"></section>
<main id="rail"></main>
<script nonce="${nonce}" src="${js}"></script>
</body></html>`;
  }
}

function activate(ctx) {
  const provider = new RailProvider(ctx);
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider('housePanel.promptRail', provider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.tabGroups.onDidChangeTabs(() => provider.onActiveTab()),
    vscode.window.tabGroups.onDidChangeTabGroups(() => provider.onActiveTab()),
    vscode.commands.registerCommand('housePanel.refresh', () => provider.refresh()),
    vscode.commands.registerCommand('housePanel.pickSession', async () => {
      const s = rail.listSessions(workspaceDirs(), 40);
      const pick = await vscode.window.showQuickPick(
        [{ label: 'Newest session (follow)', file: null }].concat(s.map(x => ({
          label: rail.sessionTitle(x.file) || x.id.slice(0, 8),
          description: new Date(x.mtime).toLocaleString() + ' · ' + Math.round(x.bytes / 1024) + ' KB', file: x.file }))));
      if (pick) provider.onMessage({ type: 'pick', file: pick.file });
    }),
    { dispose: () => provider.stop() });
}

function deactivate() {}

module.exports = { activate, deactivate, RailProvider };   // RailProvider exported for tests
