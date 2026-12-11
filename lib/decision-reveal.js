// Feature 5 (host part, reveal): when a NEW open question appears in any source (the decision file or an add-on), bring the Open decisions view into
// sight without taking keyboard focus. Only a question that is new since the last look counts; what was already open when the
// panel started does not. A VS Code extension cannot collapse a view pane, so "collapse when the last question is answered" is
// done inside the view (media/decisions.js); this module only opens.
// Depends on: lib/decision-signal.js, lib/decisionfile.js. Setting: chatRibbon.autoRevealDecisions (default true).
'use strict';
const fs = require('fs');
const path = require('path');
const signal = require('./decision-signal');
const decisionfile = require('./decisionfile');

class Reveal {
  // deps: { vscode, getOpenRows()->[{id, source?}] (open rows of every source; file rows have no source), getFile()->path,
  //         getView()->WebviewView|null, enabled()->bool, log(line) }
  // Without getOpenRows, the open rows of the one decision file at getFile() are used.
  constructor(deps) { this.d = deps; this.prev = null; this.file = null; this.revealed = 0; }

  openNow() {
    const f = this.d.getFile ? this.d.getFile() : null;
    const switched = f !== this.file;
    this.file = f;
    if (typeof this.d.getOpenRows === 'function') {
      const rows = this.d.getOpenRows();
      // Another decision file was chosen: what is already open in it is not new.
      if (switched && this.prev) for (const r of rows) if (!r.source) this.prev.add(r.id);
      return rows;
    }
    if (!f) return null;
    if (switched) this.prev = null;
    return decisionfile.openList(decisionfile.readFile(f).records);
  }

  check() {
    const open = this.openNow();
    if (!open) { this.prev = null; return []; }
    const fresh = signal.newOpenIds(this.prev, open);
    this.prev = new Set(open.map(d => d.id));
    // The ids are recorded either way, so a later window switch does not fire an old question.
    if (fresh.length && this.d.enabled() && this.mayReveal()) this.reveal();
    return fresh;
  }

  mayReveal() {
    if (typeof this.d.mayReveal !== 'function') return true;
    try { return this.d.mayReveal() !== false; } catch { return false; }
  }

  // beforeReveal() may return a promise (the context key that shows the view is set first); a reveal of a view whose `when` is still false does nothing.
  reveal() {
    let wait = null;
    if (typeof this.d.beforeReveal === 'function') { try { wait = this.d.beforeReveal(); } catch { wait = null; } }
    if (wait && typeof wait.then === 'function') { wait.then(() => this.doReveal(), () => this.doReveal()); return; }
    this.doReveal();
  }

  doReveal() {
    this.revealed++;
    const v = this.d.getView();
    try {
      if (v && typeof v.show === 'function') v.show(true);                       // true = keep focus where it is
      else void this.d.vscode.commands.executeCommand('chatRibbon.decisions.focus', { preserveFocus: true });   // the view was never opened this session
    } catch (e) { this.d.log('reveal failed: ' + (e && e.message || e)); }
  }
}

// ---- Which window may reveal ----
// scope: 'all' | 'chat-windows' (default) | 'this-window'. Probes are injected so tests need no tabs or processes.
// d: { scope(), hasChatTab()->bool, liveSessions()->[{pid,cwd}], folders()->[path], platform, kill(pid,0), lastWindow()->{window,at}|undefined, windowId }
function makeMayReveal(d) {
  return function mayReveal() {
    const scope = d.scope();
    if (scope === 'all') return true;
    if (scope === 'this-window') { const w = d.lastWindow(); return !!w && w.window === d.windowId; }
    try { if (d.hasChatTab()) return true; } catch { /* no tab information */ }
    try {
      const folders = d.folders();
      return d.liveSessions().some(s => alive(s.pid, d.kill) && folders.some(f => inside(s.cwd, f, d.platform)));
    } catch { return false; }
  };
}

function alive(pid, kill = process.kill.bind(process)) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

// true when cwd is the folder or inside it; win32 compares without case (the same folder is reported as C:\x and c:\x)
function inside(cwd, folder, platform) {
  if (typeof cwd !== 'string' || typeof folder !== 'string' || !cwd || !folder) return false;
  const p = platform === 'win32' ? path.win32 : path.posix;
  let a = p.resolve(cwd), b = p.resolve(folder);
  if (platform === 'win32') { a = a.toLowerCase(); b = b.toLowerCase(); }
  const rel = p.relative(b, a);
  return rel === '' || (!rel.startsWith('..') && !p.isAbsolute(rel));
}

// The session files of live Claude Code chats: <dir>/*.json with pid and cwd. Unreadable or odd files are skipped; never throws.
function readSessions(dir) {
  const out = [];
  try {
    for (const n of fs.readdirSync(dir).filter(x => x.endsWith('.json')).slice(0, 200)) {
      try {
        const f = path.join(dir, n);
        if (fs.statSync(f).size > 65536) continue;
        const j = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (j && Number.isInteger(j.pid) && typeof j.cwd === 'string') out.push({ pid: j.pid, cwd: j.cwd });
      } catch { /* skip this file */ }
    }
  } catch { /* no sessions folder */ }
  return out;
}

// A tab of Claude Code's chat panel is open in this window.
function hasClaudeTab(vscode) {
  try {
    for (const g of (vscode.window.tabGroups.all || [])) for (const t of (g.tabs || [])) if (typeof (t.input && t.input.viewType) === 'string' && t.input.viewType.includes('claudeVSCodePanel')) return true;
    const a = vscode.window.tabGroups.activeTabGroup && vscode.window.tabGroups.activeTabGroup.activeTab;
    return !!(a && a.input && typeof a.input.viewType === 'string' && a.input.viewType.includes('claudeVSCodePanel'));
  } catch { return false; }
}

module.exports = { Reveal, makeMayReveal, inside, alive, readSessions, hasClaudeTab };
