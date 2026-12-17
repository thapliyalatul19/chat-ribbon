// Feature 3 (host part): the "Chats waiting on you" view. Scans Claude Code's own transcript files (lib/waiting.js), shows one
// row per waiting chat, opens a chat through Claude Code's own address in the running editor's scheme (vscode://, cursor://, ...) when that extension is installed, else copies
// the resume command. Optional single notification when a chat starts waiting (setting, off by default; never a sound).
// Depends on: lib/waiting.js. Wire-up: new WaitingView(deps), registerWebviewViewProvider('chatRibbon.waiting', view).
// Never types into a chat and never changes one.
'use strict';
const os = require('os');
const crypto = require('crypto');
const path = require('path');
const rail = require('./rail');
const waiting = require('./waiting');
const cfgmod = require('./config');

const CLAUDE_CODE_ID = 'anthropic.claude-code';
const OLD_MS = 24 * 3600000;          // a chat waiting longer than this carries an age label

class WaitingView {
  // deps: { vscode, extensionUri, projectsRoot()->string, log(line) }
  constructor(deps) {
    this.d = deps; this.view = null; this.timer = null; this.scanner = null; this.scannerKey = '';
    this.rows = []; this.known = null; this.sig = null; this.notified = 0; this.tickMs = 0;
    // A host that wants the row count (onCount) needs scans without the view: the timer starts here. It does not keep the process alive.
    if (typeof deps.onCount === 'function') this.start();
  }

  cfg(name, dflt) { const v = cfgmod.getSetting(this.d.vscode, name); return v === undefined || v === null || v === '' ? dflt : v; }

  // Your own (user or machine) value only: a folder's settings never choose a folder that is read.
  permissionFolder() {
    const c = this.d.vscode.workspace.getConfiguration('chatRibbon');
    const i = typeof c.inspect === 'function' ? c.inspect('permissionWaitFolder') : null;
    return i && typeof i.globalValue === 'string' ? i.globalValue.trim() : '';
  }

  getScanner() {
    const root = this.d.projectsRoot(), maxAgeDays = Number(this.cfg('waitingMaxAgeDays', 14)) || 14;
    const permissionWaitFolder = this.permissionFolder();
    const key = root + '|' + maxAgeDays + '|' + permissionWaitFolder;
    if (!this.scanner || this.scannerKey !== key) { this.scanner = new waiting.Scanner({ root, maxAgeDays, permissionWaitFolder, phrases: this.d.phrases }); this.scannerKey = key; this.known = null; this.sig = null; }
    return this.scanner;
  }

  resolveWebviewView(view) {
    const vscode = this.d.vscode;
    this.release();
    this.view = view;
    const w = view.webview, media = vscode.Uri.joinPath(this.d.extensionUri, 'media');
    w.options = { enableScripts: true, localResourceRoots: [media] };
    const nonce = crypto.randomBytes(16).toString('hex');
    w.html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(media, 'waiting.css'))}"><title>Chats waiting on you</title></head>
<body><div id="root"></div><script nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(media, 'waiting.js'))}"></script></body></html>`;
    this.viewSubs = [
      w.onDidReceiveMessage(m => this.onMessage(m)),
      view.onDidDispose(() => this.viewGone(view)),
      view.onDidChangeVisibility(() => { if (view.visible) this.refresh(true, true); }),
    ];
    this.start();
  }

  // The view was closed, or hidden because its list is empty (hideEmptySections): VS Code disposes it. The scan goes on every
  // 30 s, because the title count and the key that shows the view again (chatRibbon.hasWaiting) come from it. Until 0.3.7 the
  // dispose stopped the timer, so an emptied view never came back in that window.
  viewGone(view) {
    if (this.view !== view) return;                     // an older view, already let go of (the view was resolved again)
    for (const d of this.viewSubs || []) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
    this.viewSubs = [];
    this.view = null;
    this.start();
  }

  // Let go of the view's listeners and stop the timer (the core was replaced, or the view is resolved again).
  release() {
    for (const d of this.viewSubs || []) { try { d && d.dispose && d.dispose(); } catch { /* already gone */ } }
    this.viewSubs = [];
    this.stop();
    this.view = null;
  }

  // The timer runs whether or not the view was ever opened: every 10 s with a view (as before), every 30 s without one.
  start() {
    const ms = this.view ? 10000 : 30000;
    if (this.timer && this.tickMs !== ms) { clearInterval(this.timer); this.timer = null; }
    if (!this.timer) { this.tickMs = ms; this.timer = setInterval(() => this.refresh(true), ms); if (this.timer.unref) this.timer.unref(); }
    this.refresh(true);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  present(rows, now) {
    return rows.map(r => {
      const waited = waiting.waitedText(r.since, now), old = now - r.since >= OLD_MS;
      return { id: r.id, project: r.project, kind: r.kind, question: firstLine(r.question), full: (String(r.question || '') + (r.message ? '\n' + r.message : '')).slice(0, 2000), confirmed: !!r.confirmed, waited, since: r.since, old, ageLabel: old ? 'waiting ' + waited : '' };
    });
  }

  // Rows whose chat was answered (or acted on) in a decision source at or after the chat began waiting are dropped.
  dropAnswered(rows) {
    if (typeof this.d.answeredChats !== 'function') return rows;
    let list;
    try { list = this.d.answeredChats(); } catch (e) { this.d.log('answered chats failed: ' + (e && e.message || e)); return rows; }
    if (!Array.isArray(list) || !list.length) return rows;
    return rows.filter(r => !list.some(a => a && a.chat === r.id && Number(a.at) >= r.since));
  }

  // Runs even when the view is closed (the optional alert needs it); the scanner itself limits the cost to one scan per 10 s.
  // resend = the page asked, or came back into sight: send the list even when it did not change.
  refresh(force, resend) {
    let rows;
    try { rows = this.dropAnswered(this.getScanner().scan(!!force)); } catch (e) { this.d.log('waiting scan failed: ' + (e && e.message || e)); return; }
    const now = Date.now();
    const keys = new Set(rows.map(r => r.file + '|' + r.since));
    if (this.known === null) this.known = keys;                                  // chats already waiting at the first scan raise no alert
    else {
      for (const k of [...this.known]) if (!keys.has(k)) this.known.delete(k);     // a chat that stopped waiting is forgotten: the set does not grow for ever
      const fresh = rows.filter(r => !this.known.has(r.file + '|' + r.since));
      fresh.forEach(r => this.known.add(r.file + '|' + r.since));
      if (fresh.length && this.cfg('waitingAlert', false) === true) fresh.slice(0, 3).forEach(r => this.alert(r));
    }
    this.rows = rows;
    const shown = this.present(rows, now);
    const incomplete = this.getScanner().incomplete || 0;
    const sig = JSON.stringify([incomplete, shown.map(r => [r.id, r.waited, r.kind, r.question, r.full, r.old, r.confirmed])]);
    if (typeof this.d.onCount === 'function') { try { this.d.onCount(rows.length); } catch (e) { this.d.log('onCount failed: ' + (e && e.message || e)); } }
    if (this.view) {
      this.view.badge = rows.length ? { value: rows.length, tooltip: rows.length + ' chat(s) waiting on you' } : undefined;
      if (this.view.visible && (resend || sig !== this.sig)) { this.view.webview.postMessage({ type: 'data', rows: shown, incomplete }); this.sig = sig; }   // remember only what was sent
    }
  }

  // One notification, no sound. The button opens the chat.
  async alert(r) {
    const vscode = this.d.vscode;
    this.notified++;
    const pick = await vscode.window.showInformationMessage(`A chat in ${r.project} is waiting on you. ${r.kind === 'ask' ? 'Answer requested' : r.kind === 'permission' ? (r.confirmed ? 'Waiting for permission' : 'May need permission') : 'Possible question'}: ${firstLine(r.question, 100)}`, 'Open chat');
    if (pick === 'Open chat') this.open(r.id);
  }

  async open(id) {
    const vscode = this.d.vscode;
    const row = this.rows.find(r => r.id === id);
    if (!row) return this.note('That chat is no longer waiting.');
    const ext = vscode.extensions && vscode.extensions.getExtension(CLAUDE_CODE_ID);
    const here = this.openFolderHolds(row);
    if (ext && here) {
      try {
        const ok = await vscode.env.openExternal(vscode.Uri.parse(`${(vscode.env && vscode.env.uriScheme) || 'vscode'}://${CLAUDE_CODE_ID}/open?session=${encodeURIComponent(id)}`));
        if (ok !== false) return this.note('Asked Claude Code to open this chat.');
      } catch (e) { this.d.log('open chat failed: ' + (e && e.name || 'error')); }
    }
    const cmd = waiting.resumeCommand(row);
    const why = ext && !here ? `This chat belongs to another folder (${shown(row.project)}). Claude Code opens only chats of the folder this window has open.`
      : 'VS Code cannot open this chat from here.';
    if (!cmd) return this.note(why + ' Its session id is not in the usual form, so no command was copied.');
    await vscode.env.clipboard.writeText(cmd);
    this.note(why + ` The command to resume it is copied. Open a terminal in the chat's own folder${row.cwd ? ' (' + shown(row.cwd) + ')' : ''}, then paste it.`);
  }

  // Claude Code's own /open address finds only the chats of this window's first folder (no folder open: your home folder);
  // for any other it starts a new, empty chat (seen with 2.1.339). Compared the way Claude Code names its project folders.
  openFolderHolds(row) {
    const folders = (this.d.vscode.workspace && this.d.vscode.workspace.workspaceFolders) || [];
    const folder = folders.length ? folders[0].uri.fsPath : os.homedir();
    const want = rail.projectDirName(folder), have = path.basename(path.dirname(row.file));
    return process.platform === 'win32' || process.platform === 'darwin' ? want.toLowerCase() === have.toLowerCase() : want === have;
  }

  note(text) { if (this.view) this.view.webview.postMessage({ type: 'note', text }); }

  onMessage(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'ready') return this.refresh(true, true);
    if (m.type === 'open' && typeof m.id === 'string' && m.id && m.id.length < 300) return this.open(m.id);
  }
}

// Text from a transcript, shown to the reader: control characters removed, length limited.
function shown(t) { return String(t || '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200); }

function firstLine(t, n = 160) {
  const s = String(t || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

module.exports = { WaitingView, firstLine };
