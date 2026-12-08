// Feature 1 (host part): the five navigation commands. Moves the rail selection and scrolls the Claude chat to the
// prompt through the SAME route the "Jump to in chat" button uses (lib/actions.js jump). Never types or sends.
// Depends on: lib/nav.js, lib/actions.js (jump). Wire-up: new NavController(...) + register(ctx.subscriptions).
'use strict';
const nav = require('./nav');

class NavController {
  // deps: { vscode, jump(text)->Promise, getData()->{file,prompts}|null, postSelect(index,file), log(line) }
  constructor(deps) {
    this.d = deps; this.selected = null; this.selFile = null;
    this.running = false; this.pending = null;
  }

  selectedFor(file) { return this.selFile === file ? this.selected : null; }

  // The reader clicked a turn in the rail: select it, do not scroll the chat.
  select(index, file) { this.selected = index; this.selFile = file; }

  async run(op, arg) {
    const data = this.d.getData();
    if (!data || !data.prompts || !data.prompts.length) { this.d.vscode.window.setStatusBarMessage('Chat Ribbon: no prompts to move to', 2500); return null; }
    if (this.selFile !== data.file) { this.selected = null; this.selFile = data.file; }
    const count = data.prompts.length;
    if (op === 'goto' && arg == null) {
      const v = await this.d.vscode.window.showInputBox({
        prompt: `Go to prompt number (1 to ${count})`, placeHolder: String(count),
        validateInput: s => (nav.target('goto', null, count, s) == null ? `Type a whole number from 1 to ${count}` : null) });
      if (v == null) return null;
      arg = v;
    }
    const i = nav.target(op, this.selected, count, arg);
    if (i == null) { this.d.vscode.window.setStatusBarMessage(`Chat Ribbon: there is no prompt ${arg}`, 2500); return null; }
    const atEnd = (op === 'next' && i === this.selected) || (op === 'prev' && i === this.selected);
    this.selected = i;
    this.d.postSelect(i, data.file);
    if (atEnd) this.d.vscode.window.setStatusBarMessage(op === 'next' ? 'Chat Ribbon: this is the last prompt' : 'Chat Ribbon: this is the first prompt', 2000);
    const p = data.prompts[i];
    // A prompt from before a /clear is in an earlier file; the chat in front of you no longer shows it.
    const lastPart = data.prompts[data.prompts.length - 1].part;
    if (p.part !== undefined && lastPart !== undefined && p.part < lastPart) {
      this.d.vscode.window.setStatusBarMessage(`Prompt ${i + 1} is from before /clear: the rail shows it, the chat no longer does`, 3500);
      return i;
    }
    this.scroll(p.text);
    return i;
  }

  // One chat scroll at a time, newest request wins: quick key presses never overlap (the clipboard is saved and put back per jump).
  scroll(text) {
    this.pending = text;
    if (this.running) return;
    this.running = true;
    (async () => {
      try { while (this.pending != null) { const t = this.pending; this.pending = null; try { await this.d.jump(t); } catch (e) { this.d.log('nav jump failed: ' + (e && e.name || 'error')); } } }
      finally { this.running = false; }
    })();
  }
}

NavController.prototype.idle = function () { return new Promise(r => { const t = () => (this.running ? setTimeout(t, 5) : r()); t(); }); };

const COMMANDS = {
  'chatRibbon.nextPrompt': ['next'], 'chatRibbon.previousPrompt': ['prev'],
  'chatRibbon.firstPrompt': ['first'], 'chatRibbon.lastPrompt': ['last'], 'chatRibbon.goToPrompt': ['goto'],
};

function register(vscode, controller, subscriptions) {
  for (const [cmd, [op]] of Object.entries(COMMANDS)) subscriptions.push(vscode.commands.registerCommand(cmd, () => controller.run(op)));
}

module.exports = { NavController, register, COMMANDS };
