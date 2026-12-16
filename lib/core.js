// Chat Ribbon for Claude Code, the core: everything except the shell (extension.js) and the update code (lib/update-host.js).
// Reads Claude Code session transcripts from disk and shows your prompts, the first line of each reply and open questions.
// Makes no network requests. start(host) returns the Core the shell holds; the shell can swap it for a newer one without a window reload.
'use strict';
// Replaced by the shell's api at the start of start(): a core from a folder VS Code has not loaded yet must not use its own require('vscode').
let vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const safefs = require('./safefs');
const rail = require('./rail');
const actions = require('./actions');
const cfg = require('./config');
const decisionfile = require('./decisionfile');
const details = require('./details');
const navhost = require('./nav-host');
const waitinghost = require('./waiting-host');
const foreignViews = require('./foreign-views');
const signal = require('./decision-signal');
const state = require('./session-state');
const { Reveal, makeMayReveal, readSessions, hasClaudeTab } = require('./decision-reveal');
const addons = require('./api');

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
// When none matches, every folder is listed (so a chat can be picked) and unmatched = true (so none is followed by itself).
function projectScan() {
  const root = projectsRoot();
  const read = state.readProjects(root);
  const want = (vscode.workspace.workspaceFolders || []).map(f => rail.projectDirName(f.uri.fsPath));
  const same = (a, b) => (process.platform === 'win32' || process.platform === 'darwin' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const hit = read.names.filter(n => want.some(w => same(n, w)));
  return { root, error: read.error, unmatched: want.length > 0 && !hit.length, dirs: (hit.length ? hit : read.names).map(n => path.join(root, n)) };
}
function workspaceDirs() { return projectScan().dirs; }

class RailProvider {
  constructor(ctx) {
    this.ctx = ctx;
    this.view = null;
    this.pinned = null;          // a file you picked; null = follow the newest session
    this.watcher = null;
    this.watchedFile = null;
    this.timer = null;
    this.salt = crypto.randomBytes(8).toString('hex');
    this.sids = new Map();       // opaque session id -> file, rebuilt from the sessions the host itself listed
    this.nav = new navhost.NavController({
      vscode,
      jump: text => actions.jump(vscode, text, l => this.log(l), { expectLabel: this.expectedLabel(), allowPaste: cfg.getSetting(vscode, 'scrollChatByPaste') === true }),
      // A key can be pressed while the ribbon is closed or was never opened: read the chat now.
      getData: () => {
        if (!this.view || !this.view.visible) this.refresh(false, true);
        return this.lastMsg && this.lastMsg.data ? { file: this.lastMsg.file, prompts: this.lastMsg.data.prompts } : null;
      },
      postSelect: (index, file) => { if (this.view) this.view.webview.postMessage({ type: 'select', index, file }); shared.events.select(path.basename(file || '', '.jsonl'), index); },
      log: l => this.log(l),
    });
  }

  resolveWebviewView(view) {
    this.release();
    this.view = view;
    // The installed version, shown in grey beside the view title; read from the extension's own package file.
    this.setDescription();
    this.setHtml();
    this.viewSubs = [
      view.webview.onDidReceiveMessage(m => this.onMessage(m)),
      view.onDidDispose(() => { this.stop(); this.view = null; }),
      view.onDidChangeVisibility(() => { if (view.visible) this.refresh(); }),
    ];
    // The newest session can change (a new window, a /clear): re-check every 5 s.
    this.timer = setInterval(() => { this.applyDecisions(); if (view.visible) this.refresh(true); }, 5000);
    this.watchDecisions();
    this.refresh();
  }

  // Beside the view title: the version, then the two counts (0 still reads as 0).
  setDescription() {
    if (!this.view) return;
    const pj = this.ctx && this.ctx.extension && this.ctx.extension.packageJSON;
    const live = shared.host && shared.host.liveVersion;       // set by the shell after an in-place update
    const version = typeof live === 'string' && live ? live : pj && typeof pj.version === 'string' ? pj.version : '';
    const parts = [];
    if (version) parts.push('v' + version);
    parts.push(`decisions ${shared.counts.open} · waiting ${shared.counts.waiting}`);
    this.view.description = parts.join(' · ');
  }

  // Let go of the view: its listeners, timers and watchers (the core was replaced, or the view is resolved again).
  release() {
    for (const d of this.viewSubs || []) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
    this.viewSubs = [];
    this.stop();
    this.view = null;
  }

  stop() {
    if (this.watcher) { this.watcher.close(); this.watcher = null; }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.dWatcher) { this.dWatcher.close(); this.dWatcher = null; }
    clearTimeout(this.tw); clearTimeout(this.tdw);
  }

  // Forget everything chosen so far (the projects folder changed): no old path stays selected or watched.
  resetSelection() {
    this.pinned = null; this.focusFile = null; this.autoFile = null; this.tabMatch = null;
    if (this.watcher) { this.watcher.close(); this.watcher = null; }
    this.watchedFile = null; this.parsedSig = null; this.lookSig = null;
    this.titles = new Map(); this.firsts = new Map(); this.sids = new Map();
    clearTimeout(this.tw);
  }

  setHtml() {
    const root = this.ctx.extensionUri;
    this.view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(root, 'media')] };
    this.view.webview.html = this.html(this.view.webview, root);
  }

  // Follow the chat tab you focus. VS Code exposes the active tab's label; a Claude chat tab's
  // label is the session's title (a /rename, or the auto title), which the transcript records.
  onActiveTab() {
    const tab = vscode.window.tabGroups.activeTabGroup && vscode.window.tabGroups.activeTabGroup.activeTab;
    if (!tab || !(tab.input instanceof vscode.TabInputWebview)) return;
    const label = String(tab.label || '').trim();
    const chat = /claudeVSCodePanel/.test(String(tab.input.viewType || ''));
    // A tab label is a chat title, often made from a prompt: only its length is logged.
    this.log(`active webview tab: label ${label.length} chars, viewType="${tab.input.viewType}"`);
    if (!label) return;
    if (!chat) return;                        // another extension's page says nothing about which chat you are in
    const sessions = rail.listSessions(workspaceDirs(), 40, projectsRoot());
    const hits = state.distinctChats(rail.matchTabAll(label, sessions, s => [this.titleOf(s)]), projectsRoot());
    const was = this.tabMatch + '|' + this.focusFile;
    if (!hits.length) {
      this.log('  no session has this tab title; staying on current');
      this.tabMatch = 'none';
    } else {
      this.tabMatch = hits.length > 1 ? 'many' : 'one';
      this.focusFile = hits[0].file;
      this.log(`  -> ${path.basename(hits[0].file)} (${hits.length} match)`);
    }
    if (was === this.tabMatch + '|' + this.focusFile) return;
    this.watchedFile = null;
    this.refresh();
  }

  labelOf(s) {
    const named = this.titleOf(s);
    if (named) return named;
    this.firsts = this.firsts || new Map();
    if (!this.firsts.get(s.file)) this.firsts.set(s.file, rail.firstPrompt(s.file, undefined, projectsRoot()));   // a found first prompt never changes; retry while none
    const fp = (this.firsts.get(s.file) || "").replace(/<\/?pasted_content[^>]*>/g, "").trim();
    return fp ? '“' + (fp.length > 40 ? fp.slice(0, 39) + '…' : fp) + '”' : null;
  }

  titleOf(s) {
    this.titles = this.titles || new Map();
    let c = this.titles.get(s.file);
    if (!c || c.mtime !== s.mtime) { c = { mtime: s.mtime, title: rail.sessionTitle(s.file, projectsRoot()) }; this.titles.set(s.file, c); }
    return c.title;
  }

  log(line) {
    if (shared.hostLog) { shared.hostLog(line); return; }      // the shell owns the output channel
    if (!this.out) { this.out = vscode.window.createOutputChannel('Chat Ribbon'); if (this.ctx && this.ctx.subscriptions) this.ctx.subscriptions.push(this.out); }
    this.out.appendLine(`${new Date().toLocaleTimeString()} ${line}`);
  }

  currentFile(sessions, unmatched) {
    // A remembered file is used only while it is still a regular file inside the projects folder.
    const ok = f => !!f && !!safefs.checkedFile(f, projectsRoot());
    if (ok(this.pinned)) return this.pinned;
    // The chat tab you last focused wins over "newest", until a different tab is focused.
    if (ok(this.focusFile)) return this.focusFile;
    // No chat of the open folder: another folder's newest chat is never followed by itself.
    if (!sessions.length || unmatched) return null;
    // Several windows write at once; switch away from the followed session only once it has
    // been idle 2 minutes, so the rail does not flip between live windows.
    const cur = this.autoFile && sessions.find(s => s.file === this.autoFile);
    if (!cur || Date.now() - cur.mtime > 120000) this.autoFile = sessions[0].file;
    return this.autoFile;
  }

  // How the shown chat was chosen, as the header says it.
  matchState(file, sessions, title) {
    const now = Date.now();
    let mtime = now;
    try { mtime = fs.statSync(file).mtimeMs; } catch { /* gone */ }
    const pinned = !!this.pinned;
    const tab = pinned ? null : (this.tabMatch || null);
    // Following "the newest" while another chat is being written too is a guess.
    const live = !pinned && !tab ? sessions.filter(s => now - s.mtime < state.LIVE_MS) : [];
    const liveRivals = live.length > 1 && state.distinctChats(live, projectsRoot()).length > 1;
    return state.headerState({ pinned, tab, liveRivals, mtime, now, title });
  }

  // Everything that can change the header or the empty state without the shown file changing.
  look(scan, sessions, file) {
    const installed = !!(vscode.extensions && vscode.extensions.getExtension('anthropic.claude-code'));
    const empty = state.emptyState({ file, root: scan.root, error: scan.error, sessions: sessions.length, installed, folderUnmatched: scan.unmatched });
    const match = file ? this.matchState(file, sessions, this.labelOf(sessions.find(s => s.file === file) || { file, mtime: 0 })) : null;
    return { empty, match, sig: JSON.stringify([empty, match, !!this.pinned]) };
  }

  watch(file) {
    if (this.watchedFile === file) return;
    if (this.watcher) this.watcher.close();
    this.watchedFile = file;
    try {
      this.watcher = fs.watch(file, () => { clearTimeout(this.tw); this.tw = setTimeout(() => this.refresh(), 400); });
      // A watcher that fails (the file was replaced or removed) is dropped; the next refresh makes a new one.
      this.watcher.on('error', () => { try { this.watcher.close(); } catch { /* closed */ } this.watcher = null; this.watchedFile = null; });
    } catch { this.watcher = null; }
  }

  // load = read the chat even with no ribbon view (the keyboard commands need it).
  refresh(quiet, load) {
    if (!this.view && !load) return;
    const t0 = Date.now();
    const scan = projectScan();
    const sessions = rail.listSessions(scan.dirs, 40, scan.root);
    const file = this.currentFile(sessions, scan.unmatched);
    const look = this.look(scan, sessions, file);
    const same = !!this.lastMsg && this.lookSig === look.sig;
    // A transcript that did not change (size + mtime, same options) is not parsed again; the last parse is posted as is.
    let sig = null;
    try { const st = fs.statSync(file); sig = [file, st.size, st.mtimeMs, cfg.getSetting(vscode, 'followClear')].join('|'); } catch { sig = null; }
    // The quiet 5-second look also compares size and time, so a change the file watcher missed is still found.
    if (quiet && same && (file === this.watchedFile || !file) && (!sig || sig === this.parsedSig)) return;
    if (sig && sig === this.parsedSig && same && this.lastMsg.file === file) { if (file) this.watch(file); this.applyDecisions(true); return; }
    this.parsedSig = sig;
    this.lookSig = look.sig;
    if (!file) { if (this.watcher) this.watcher.close(); this.watcher = null; this.watchedFile = null; }
    let data = { files: [], prompts: [], open: [], title: null };
    let error = null;
    if (file) {
      try {
        const follow = cfg.getSetting(vscode, 'followClear');
        data = rail.limitPrompts(follow ? rail.sitting(file, { root: scan.root }) : { ...rail.parseFile(file, { root: scan.root }), files: [file] });
      } catch (e) { error = String(e && e.message || e); }
      this.watch(file);
    }
    // Titles cost a whole-file read; titleOf re-reads only files that changed.
    this.sids = new Map();
    const sidOf = f => { const id = crypto.createHash('sha256').update(this.salt + '|' + f).digest('hex').slice(0, 16); this.sids.set(id, f); return id; };
    const list = sessions.map(s => ({ file: s.file, sid: sidOf(s.file), id: s.id, mtime: s.mtime, bytes: s.bytes, title: this.labelOf(s) }));
    // The header shows the same label as the session list.
    const curS = file && (sessions.find(s => s.file === file) || { file, id: path.basename(file, '.jsonl') });
    if (curS && !data.title) data.title = this.labelOf(curS);
    this.lastMsg = { type: 'data', sessions: list, file, pinned: !!this.pinned, data, match: look.match, empty: look.empty, error, ms: Date.now() - t0,
      jumpOn: cfg.getSetting(vscode, 'scrollChatByPaste') === true };   // the page draws a waiting menu differently when the chat cannot be scrolled
    this.applyDecisions(true);
  }

  // The "Waiting on you" bar reads the decision file (if the setting names one). Posted again only when its open list changed.
  watchDecisions() {
    const f = decisionFile();
    if (!f) return;
    try {
      this.dWatcher = fs.watch(f, () => { clearTimeout(this.tdw); this.tdw = setTimeout(() => this.applyDecisions(), 400); });
      this.dWatcher.on('error', () => { try { this.dWatcher.close(); } catch { /* closed */ } this.dWatcher = null; });
    } catch { this.dWatcher = null; }
  }

  restartDecisionWatch() {
    if (this.dWatcher) { this.dWatcher.close(); this.dWatcher = null; }
    this.watchDecisions();
  }

  applyDecisions(force) {
    if (!this.view || !this.lastMsg) return;
    const f = decisionFile();
    shared.hub.poll();
    // The bar lists the open rows of the decisions file and of every add-on source (the file is the built-in source).
    const bar = f || shared.hub.has() ? decisionfile.buildBar(shared.hub.openRows(), Date.now(), true) : null;
    if (bar) bar.dk = decisionKey(f);
    const sig = decisionfile.signature(bar) + '|' + (f ? 1 : 0) + '|' + this.runningFlag();
    if (!force && sig === this.lastSig) return;
    this.lastSig = sig;
    this.lastMsg = { ...this.lastMsg, ledger: bar };
    const shown = this.presented();
    this.view.webview.postMessage(shown);
    if (shown.file && shown.data && shown.data.prompts) shared.events.render(path.basename(shown.file, '.jsonl'), shown.data.prompts.length, bar ? bar.waiting.length : 0);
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
    routeAnswer(m, out => {
      if (this.view) this.view.webview.postMessage({ type: 'result', id: m.id, saved: out.saved, sentAt: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), message: out.message });
      this.applyDecisions(true);
      shared.decisions && shared.decisions.refresh();
    });
  }

  // Drop / Keep on a row of an add-on source (the buttons exist only for sources that have those functions).
  actDecision(what, m) {
    shared.hub.act(what, m.id).then(r => {
      if (r.message && this.view) this.view.webview.postMessage({ type: 'result', id: m.id, saved: false, message: r.message });
      this.applyDecisions(true);
      shared.decisions && shared.decisions.refresh();
    });
  }

  // The page's prompt rows, as the host last sent them (a message is answered from these, never from text the page supplies).
  promptRows() { return this.lastMsg && this.lastMsg.data && Array.isArray(this.lastMsg.data.prompts) ? this.lastMsg.data.prompts : []; }

  // The title the ribbon's chat carries, for the check that the chat tab in front is that chat.
  expectedLabel() {
    const m = this.lastMsg;
    if (!m || !m.file) return null;
    let mtime = 0;
    try { mtime = fs.statSync(m.file).mtimeMs; } catch { return null; }
    return this.titleOf({ file: m.file, mtime }) || null;
  }

  // Every message from the page is checked for type and shape; ids and indexes must name rows the host sent.
  async onMessage(m) {
    if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
    const idx = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
    const rows = this.promptRows();
    if (USER_ACTIONS.has(m.type)) shared.touch();
    switch (m.type) {
      case 'ready': case 'refresh': return this.refresh();
      case 'navKey': return typeof m.op === 'string' && Object.values(navhost.COMMANDS).some(([op]) => op === m.op) ? this.nav.run(m.op) : undefined;
      case 'navSelect':
        if (!idx(m.index, rows.length)) return undefined;
        this.nav.select(m.index, this.lastMsg.file);
        return shared.events.select(path.basename(this.lastMsg.file || '', '.jsonl'), m.index);
      // An answer click in the Waiting on you bar has its own message type, so any decision id (even one shaped like 3:1) is accepted.
      case 'answerDecision':
        return typeof m.id === 'string' && m.id !== '' && m.id.length <= 300 && typeof m.text === 'string' && m.text.length <= 12000 && (m.dk === undefined || typeof m.dk === 'string')
          ? this.answerDecision(m) : undefined;
      // The page names a chat by the opaque id the host gave it; '' = follow the newest chat. Never a path.
      case 'dropDecision': case 'keepDecision':
        return typeof m.id === 'string' && m.id !== '' && m.id.length <= 300 ? this.actDecision(m.type === 'dropDecision' ? 'drop' : 'keep', m) : undefined;
      case 'pick': {
        if (m.sid === '' || m.sid === null) return this.pickFile(null);
        const file = typeof m.sid === 'string' ? this.sids.get(m.sid) : undefined;
        if (!file) { this.log('pick ignored: unknown session id'); return; }
        return this.pickFile(file);
      }
      case 'copy': case 'jump': {
        if (!idx(m.i, rows.length)) return;
        const p = rows[m.i];
        let text;
        if (m.type === 'copy') { if (m.what !== 'prompt' && m.what !== 'reply') return; text = m.what === 'prompt' ? p.text : p.reply; }
        else if (m.q !== undefined) { if (!idx(m.q, (p.questions || []).length)) return; text = p.questions[m.q].question; }
        else text = p.text;
        try {
          await actions.handle({ type: m.type, i: m.i, text: String(text == null ? '' : text) }, { vscode, log: l => this.log(l), post: x => this.view && this.view.webview.postMessage(x), expectLabel: this.expectedLabel(), allowPaste: cfg.getSetting(vscode, 'scrollChatByPaste') === true });
        } catch (e) { this.log(`action ${m.type} failed: ${e && e.name || 'error'}`); }
        return;
      }
      default: return;
    }
  }

  // Pin a chat (file = one the host listed) or follow the newest again (null).
  pickFile(file) { this.pinned = file || null; this.tabMatch = null; this.focusFile = null; this.watchedFile = null; return this.refresh(); }

  html(webview, root) {
    const media = vscode.Uri.joinPath(root, 'media');
    const script = n => webview.asWebviewUri(vscode.Uri.joinPath(media, n));
    const js = script('rail.js');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'rail.css'));
    const nonce = crypto.randomBytes(16).toString('hex');
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}"><title>Ribbon</title></head>
<body>
<header>
  <div class="top">
    <div class="who"><span id="live" class="live"></span><div class="whotext"><div id="title"></div><div id="meta"></div></div></div>
  </div>
  <div class="tools">
    <span class="pick"><select id="session" title="Session (newest first)"></select><span class="pick-chevron" aria-hidden="true"></span></span>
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
const noEvents = { render() {}, select() {}, answer() {} };
// The decisions file is the built-in source 'file' of the hub; add-ons register more through the public API (lib/api.js).
function makeHub(onChange, log) {
  const hub = new addons.DecisionHub({ onChange, log });
  hub.setBuiltin({ id: 'file', label: 'Decision file', list: () => decisionfile.readFile(decisionFile()).records });
  return hub;
}
const shared = { host: null, hostLog: null, decisions: null, reveal: null, hub: makeHub(() => {}), phrases: new addons.PhraseSet(), events: noEvents, counts: { open: 0, waiting: 0 }, touch() {} };
// Messages from a ribbon page that are something the reader did (they make this window "the window last used" for revealScope this-window).
const USER_ACTIONS = new Set(['answerDecision', 'dropDecision', 'keepDecision', 'navSelect', 'pick', 'answer', 'drop', 'keep', 'run', 'skip']);

// An answer from either view. A row of an add-on source goes to that source; anything else is answered in the decisions file.
// done(out) runs at once for the file and when the source has answered for an add-on.
function routeAnswer(m, done) {
  const pending = shared.hub.answer(m.id, m.text);
  if (pending) { pending.then(out => { shared.events.answer(out.sourceId, out.rowId, m.text, out.ok); done(out); }); return; }
  const f = decisionFile();
  // The click names the decision file the buttons were drawn from; another file now means another list.
  if (m.dk !== undefined && m.dk !== decisionKey(f)) return done({ saved: false, message: 'The decision file setting changed: refresh the panel and answer again.' });
  const out = decisionfile.answer(f, m.id, m.text);
  shared.events.answer('file', m.id, m.text, out.saved);
  done(out);
}

class DecisionsView {
  constructor(ctx) { this.ctx = ctx; this.view = null; this.timer = null; this.watcher = null; this.watched = null; this.tw = null; }

  resolveWebviewView(view) {
    this.release();
    this.view = view;
    const w = view.webview, media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    w.options = { enableScripts: true, localResourceRoots: [media] };
    const nonce = crypto.randomBytes(16).toString('hex');
    w.html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(media, 'decisions.css'))}"><title>Open decisions</title></head>
<body><div id="root"></div><script nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(media, 'decisions.js'))}"></script></body></html>`;
    this.viewSubs = [
      w.onDidReceiveMessage(m => this.onMessage(m)),
      // A removed view (the setting was emptied) must not be kept: the reveal then asks VS Code to bring the view back.
      view.onDidDispose(() => { this.stop(); if (this.view === view) this.view = null; }),
      view.onDidChangeVisibility(() => { if (view.visible) this.refresh(); }),
    ];
    this.timer = setInterval(() => this.refresh(), 5000);
  }

  release() {
    for (const d of this.viewSubs || []) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
    this.viewSubs = [];
    this.stop();
    this.view = null;
  }

  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; if (this.watcher) this.watcher.close(); this.watcher = null; this.watched = null; clearTimeout(this.tw); }

  watch(f) {
    if (this.watched === f) return;
    if (this.watcher) this.watcher.close();
    this.watcher = null; this.watched = f;
    if (f) {
      try {
        this.watcher = fs.watch(f, () => { clearTimeout(this.tw); this.tw = setTimeout(() => this.refresh(), 400); });
        this.watcher.on('error', () => { try { this.watcher.close(); } catch { /* closed */ } this.watcher = null; this.watched = null; });
      } catch { this.watcher = null; }
    }
  }

  refresh() {
    if (!this.view) return;
    const f = decisionFile();
    this.watch(f);
    shared.hub.poll();
    const r = decisionfile.readFile(f);
    const open = shared.hub.openRows();
    this.view.badge = open.length ? { value: open.length, tooltip: open.length + ' open question(s)' } : undefined;
    const now = Date.now(), tmo = cfg.getSetting(vscode, 'answerReadTimeoutMinutes');
    const done = decisionfile.doneList(r.records).map(d => ({ ...d, delivery: signal.deliveryOf(d, now, tmo) }));
    if (this.view.visible) this.view.webview.postMessage({ type: 'data', file: f, dk: decisionKey(f), truncated: r.truncated, error: r.error, open, done, sources: shared.hub.sourceList(!!f) });
    if (shared.reveal) shared.reveal.check();
  }

  onMessage(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'ready') return this.refresh();
    if (USER_ACTIONS.has(m.type)) shared.touch();
    const keyOk = typeof m.id === 'string' && m.id !== '' && m.id.length <= 300;
    if (m.type === 'run' && keyOk) return this.runStep(m.id);
    if (m.type === 'skip' && keyOk) return this.skipStep(m.id);
    if (m.type === 'showFile' && keyOk) return this.showFile(m.id);
    if ((m.type === 'drop' || m.type === 'keep') && typeof m.id === 'string' && m.id && m.id.length <= 300) {
      shared.hub.act(m.type, m.id).then(r => {
        if (r.message && this.view) this.view.webview.postMessage({ type: 'result', id: m.id, saved: false, message: r.message });
        this.refresh();
        shared.rail && shared.rail.applyDecisions(true);
      });
      return;
    }
    if (m.type !== 'answer') return;
    if (typeof m.id !== 'string' || !m.id || m.id.length > 300 || typeof m.text !== 'string' || m.text.length > 12000) return;
    routeAnswer(m, out => {
      if (this.view) this.view.webview.postMessage({ type: 'result', id: m.id, saved: out.saved, message: out.message });
      this.refresh();
      shared.rail && shared.rail.applyDecisions(true);
    });
  }

  post(m) { if (this.view) this.view.webview.postMessage(m); }

  // RUN on a step card: the source runs it, the card gets each line. The page names the row; nothing else it sends is used.
  runStep(id) {
    shared.hub.runStep(id, line => this.post({ type: 'stepLine', id, line })).then(r => {
      if (!r) return;                                      // not a step row of a source that can run
      this.post({ type: 'stepResult', id, ok: r.ok, lastLine: r.lastLine });
      this.refresh();
      shared.rail && shared.rail.applyDecisions(true);
    });
  }

  async skipStep(id) {
    const f = shared.hub.find(id);
    if (!f || typeof f.e.s.skip !== 'function') return;
    const reason = await vscode.window.showInputBox({ prompt: 'Why skip this step for now?', placeHolder: 'A short reason' });
    if (typeof reason !== 'string' || !reason.trim()) return;      // empty = cancel
    const r = await shared.hub.skipStep(id, reason.trim());
    if (r.message) this.post({ type: 'result', id, saved: false, message: r.message });
    this.refresh();
    shared.rail && shared.rail.applyDecisions(true);
  }

  // "Show file": the host reads the path from the row it holds, only an absolute path that exists.
  showFile(id) {
    const f = shared.hub.find(id);
    const file = f && f.row.step && f.row.step.file;
    if (!file || !path.isAbsolute(file) || !fs.existsSync(file)) return;
    void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
  }
}

// An opaque key of the decision file the buttons were drawn from (the path itself never goes to the page).
function decisionKey(f) { return f ? crypto.createHash('sha256').update('decision|' + f).digest('hex').slice(0, 12) : ''; }

// setContext is async: a key is sent once per value, and the promise is kept so a reveal can wait for it.
let ctxKeys = new Map();      // start() swaps in the shell's map, so a key keeps its value across an update
function setKey(key, val) {
  const c = ctxKeys.get(key);
  if (c && c.val === val) return c.p;
  const p = Promise.resolve(vscode.commands.executeCommand('setContext', key, val)).catch(() => {});
  ctxKeys.set(key, { val, p });
  return p;
}

function setDecisionContext() {
  return setKey('chatRibbon.hasDecisionFile', !!decisionFile() || shared.hub.has());
}

// The open-decision count of every source: the context key that shows the view, and the number beside the Ribbon title.
// The key turns true at once, but false only 2.5 s after the last row went: the view that was just answered is removed by VS Code
// when its `when` turns false, and its card must stay long enough to show "Answered" (2 s).
const HIDE_DELAY_MS = 2500;
let hideTimer = null;
function refreshCounts() {
  const n = shared.hub.openRows().length;
  let p;
  if (n > 0) { clearTimeout(hideTimer); hideTimer = null; p = setKey('chatRibbon.hasOpenDecisions', true); }
  else {
    const c = ctxKeys.get('chatRibbon.hasOpenDecisions');
    if (c && c.val === true) {
      p = c.p;
      if (!hideTimer) {
        hideTimer = setTimeout(() => { hideTimer = null; if (shared.hub.openRows().length === 0) setKey('chatRibbon.hasOpenDecisions', false); }, HIDE_DELAY_MS);
        if (hideTimer.unref) hideTimer.unref();
      }
    } else p = setKey('chatRibbon.hasOpenDecisions', false);
  }
  if (n !== shared.counts.open) { shared.counts.open = n; shared.rail && shared.rail.setDescription(); }
  return p;
}

// The default hub of a core that was not started by a shell (tests build the classes directly); start() uses the shell's hub.
function fileSource() { return { id: 'file', label: 'Decision file', list: () => decisionfile.readFile(decisionFile()).records }; }

const CORE_COMMANDS = new Set(['chatRibbon.refresh', 'chatRibbon.pickSession', ...Object.keys(navhost.COMMANDS)]);

// host (from the shell): { vscode, context, extensionUri, log(line), hub, phrases, events, ctxKeys, views, liveVersion }.
// The shell owns every id VS Code holds (commands, view providers, status item, output channel) and the add-on API; this core owns the rest.
function start(host) {
  vscode = host.vscode || vscode;
  const shellCtx = host.context;
  // What the providers read from the context: the pages come from THIS core's folder (the shell's own folder is the old build after an update).
  const ctx = {
    extensionUri: vscode.Uri.file(path.join(__dirname, '..')),
    get extension() { return shellCtx.extension; },
    get globalState() { return shellCtx.globalState; },
    get subscriptions() { return shellCtx.subscriptions; },
  };
  shared.host = host; shared.hostLog = host.log;
  if (host.ctxKeys) ctxKeys = host.ctxKeys;
  const subs = [];
  const provider = new RailProvider(ctx);
  const decisions = new DecisionsView(ctx);
  shared.rail = provider; shared.decisions = decisions;
  shared.counts = { open: 0, waiting: 0 };
  let waitingView = null;
  const windowId = crypto.randomBytes(8).toString('hex');
  shared.touch = () => { try { if (ctx.globalState) void ctx.globalState.update('chatRibbon.lastWindow', { window: windowId, at: Date.now() }); } catch { /* not saved: only revealScope this-window notices */ } };
  shared.hub = host.hub; shared.phrases = host.phrases; shared.events = host.events;
  host.hub.setBuiltin(fileSource());
  const mayReveal = makeMayReveal({
    scope: () => { const v = cfg.getSetting(vscode, 'revealScope'); return v === 'all' || v === 'this-window' ? v : 'chat-windows'; },
    hasChatTab: () => hasClaudeTab(vscode),
    liveSessions: () => readSessions(path.join(path.dirname(projectsRoot()), 'sessions')),
    folders: () => (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath),
    platform: process.platform,
    lastWindow: () => (ctx.globalState ? ctx.globalState.get('chatRibbon.lastWindow') : undefined),
    windowId });
  shared.reveal = new Reveal({ vscode, getOpenRows: () => shared.hub.openRows(), getFile: decisionFile, getView: () => decisions.view, log: l => provider.log(l),
    enabled: () => cfg.getSetting(vscode, 'autoRevealDecisions') !== false, mayReveal,
    // The view is hidden while it is empty: its `when` keys must be true before it can be revealed.
    beforeReveal: () => Promise.all([setDecisionContext(), setKey('chatRibbon.hasOpenDecisions', true)]) });
  // Look at every source's rows every 5 s even when the Open decisions view has never been opened this session.
  const revealTimer = setInterval(() => { try { shared.hub.poll(); refreshCounts(); shared.reveal.check(); } catch { /* unreadable file: try again later */ } }, 5000);
  setDecisionContext();
  for (const k of ['chatRibbon.hasOpenDecisions', 'chatRibbon.hasWaiting']) if (!ctxKeys.has(k)) setKey(k, false);
  waitingView = new waitinghost.WaitingView({ vscode, extensionUri: ctx.extensionUri, projectsRoot, log: l => provider.log(l), phrases: shared.phrases,
    // Chats whose question was answered in a decision source: the waiting list leaves them out.
    answeredChats: () => shared.hub.closedChatRows(),
    // The number of chats shown: the view is hidden while it is 0, so it is scanned here, not only when it is open.
    onCount: n => { shared.counts.waiting = n; setKey('chatRibbon.hasWaiting', n > 0); provider.setDescription(); } });
  // A hidden view never opens, so the scan starts here; waitingAlert only decides about the notifications.
  waitingView.start();
  subs.push(
    vscode.workspace.onDidChangeConfiguration(e => { if (cfg.affects(e, 'waitingAlert') && cfg.getSetting(vscode, 'waitingAlert') === true) waitingView.start(); }),
    // A new projects folder: nothing chosen from the old one stays selected, watched or cached. The followClear setting applies at once.
    vscode.workspace.onDidChangeConfiguration(e => {
      if (cfg.affects(e, 'projectsDir')) { provider.resetSelection(); provider.refresh(); waitingView.refresh(true, true); }
      else if (cfg.affects(e, 'followClear')) { provider.parsedSig = null; provider.refresh(); }
    }),
    vscode.workspace.onDidChangeConfiguration(e => { if (cfg.affects(e, 'decisionFile')) { setDecisionContext(); provider.restartDecisionWatch(); provider.applyDecisions(true); decisions.refresh(); } }),
    vscode.window.tabGroups.onDidChangeTabs(() => provider.onActiveTab()),
    vscode.window.tabGroups.onDidChangeTabGroups(() => provider.onActiveTab()));
  foreignViews.register(vscode, subs);

  const views = { 'chatRibbon.promptRail': provider, 'chatRibbon.decisions': decisions, 'chatRibbon.waiting': waitingView };
  let gone = false;
  return {
    providers: views,        // the real view providers (the shell registers a forwarding one per id)
    version: host.liveVersion || null,
    viewAdded(id, view) { const p = views[id]; if (p && !gone) p.resolveWebviewView(view); },
    command(id, ...args) {
      if (gone || !CORE_COMMANDS.has(id)) return undefined;
      if (id === 'chatRibbon.refresh') return provider.refresh();
      if (id === 'chatRibbon.pickSession') return pickSession(provider);
      return provider.nav.run(navhost.COMMANDS[id][0]);
    },
    // A change from an add-on (a source's rows, the phrase list) repaints the views at once.
    hubChanged() { if (gone) return; setDecisionContext(); refreshCounts(); provider.applyDecisions(true); decisions.refresh(); },
    phrasesChanged() { if (!gone) waitingView.refresh(true, true); },
    dispose() {
      gone = true;
      clearInterval(revealTimer); clearTimeout(hideTimer); hideTimer = null;
      for (const d of subs) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
      for (const p of Object.values(views)) { try { p.release(); } catch { /* already gone */ } }
      waitingView.stop(); decisions.stop(); provider.stop();
      if (shared.rail === provider) { shared.rail = null; shared.decisions = null; shared.reveal = null; shared.hostLog = null; shared.host = null; }
    },
  };
}

async function pickSession(provider) {
  const s = rail.listSessions(workspaceDirs(), 40, projectsRoot());
  const pick = await vscode.window.showQuickPick(
    [{ label: 'Newest session (follow)', file: null }].concat(s.map(x => ({
      label: rail.sessionTitle(x.file, projectsRoot()) || x.id.slice(0, 8),
      description: new Date(x.mtime).toLocaleString() + ' · ' + Math.round(x.bytes / 1024) + ' KB', file: x.file }))));
  if (pick) provider.pickFile(pick.file);
}

module.exports = { start, RailProvider, DecisionsView, CORE_COMMANDS };
