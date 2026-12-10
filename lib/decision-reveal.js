// Feature 5 (host part, reveal): when a NEW open question appears in any source (the decision file or an add-on), bring the Open decisions view into
// sight without taking keyboard focus. Only a question that is new since the last look counts; what was already open when the
// panel started does not. A VS Code extension cannot collapse a view pane, so "collapse when the last question is answered" is
// done inside the view (media/decisions.js); this module only opens.
// Depends on: lib/decision-signal.js, lib/decisionfile.js. Setting: chatRibbon.autoRevealDecisions (default true).
'use strict';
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
    if (fresh.length && this.d.enabled()) this.reveal();
    return fresh;
  }

  reveal() {
    this.revealed++;
    const v = this.d.getView();
    try {
      if (v && typeof v.show === 'function') v.show(true);                       // true = keep focus where it is
      else void this.d.vscode.commands.executeCommand('chatRibbon.decisions.focus', { preserveFocus: true });   // the view was never opened this session
    } catch (e) { this.d.log('reveal failed: ' + (e && e.message || e)); }
  }
}

module.exports = { Reveal };
