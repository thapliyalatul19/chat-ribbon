// Panel actions: extension.js routes webview messages here. Never presses Enter and never types
// into the chat box: it only copies text and scrolls the chat to a message.
'use strict';

const wait = ms => new Promise(r => setTimeout(r, ms));

// "Jump to in chat" . Claude Code has no scroll-to-message command; its chat in an EDITOR TAB does
// enable VS Code's find box (enableFindWidget, measured in its extension.js 2.1.339). So: focus that
// tab, open find, paste the start of the message; find scrolls to it. Your clipboard is put back
// afterwards. A chat in a side bar has no find box: a paste there lands in its message box (seen with
// 2.1.339), so without a chat tab nothing is pasted and the status bar says why.
// Safety: one jump at a time (a request waiting behind a running one is replaced by a newer one); the tab that was targeted is
// checked again after every wait and right before the paste, and the paste is not issued when it is no longer the tab in
// front; right before the paste the clipboard must still hold the search text (0.3.8), else nothing is pasted; the clipboard
// is put back only when it still holds the search text this code wrote.
const findText = s => (String(s || '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || '').slice(0, 80);

const isChatTab = t => !!(t && t.input && /claudeVSCodePanel/.test(String(t.input.viewType || '')));
// The editor group whose front tab is a Claude Code chat (the active group first), or null.
function chatGroup(vscode) {
  const groups = vscode.window.tabGroups;
  const isChat = g => !!(g && isChatTab(g.activeTab));
  if (isChat(groups.activeTabGroup)) return groups.activeTabGroup;
  return (groups.all || []).find(isChat) || null;
}
const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];
const NO_TAB = 'Chat Ribbon: open the chat in an editor tab to scroll it (a side-bar chat cannot be scrolled)';
const OTHER_CHAT = 'Chat Ribbon: the chat tab in front is not the chat the ribbon shows, so nothing was pasted';
const OFF = 'Chat Ribbon: scrolling the chat is off. VS Code cannot tell this extension where the keyboard focus is, so it does not paste into the chat find box; the prompt is selected in the ribbon. Setting chatRibbon.scrollChatByPaste turns it on.';
const NO_ID = 'Chat Ribbon: cannot tell which chat tab this is (no title, or two chat tabs share it), so nothing was pasted';
const MOVED = 'Chat Ribbon: focus moved away from the chat, so nothing was pasted';
const CLIP_CHANGED = 'Chat Ribbon: something else changed the clipboard just before the paste, so nothing was pasted. Try the jump again.';

const tabId = t => (t ? { label: String(t.label || '').trim(), type: String((t.input && t.input.viewType) || '') } : null);
const sameTab = (a, b) => !!a && !!b && !!a.label && a.label === b.label && a.type === b.type;
// Every Claude Code chat tab in every editor group. The API gives a tab no identifier of its own, so a tab is "positively the
// one that was targeted" only when its label is not empty and no other chat tab carries the same label.
function allChatTabs(vscode) {
  const out = [];
  for (const g of vscode.window.tabGroups.all || []) {
    const list = Array.isArray(g.tabs) ? g.tabs.slice() : [];
    if (g.activeTab && !list.includes(g.activeTab)) list.push(g.activeTab);
    for (const t of list) if (isChatTab(t)) out.push(t);
  }
  return out;
}
const isUnique = (vscode, id) => !!id && !!id.label && allChatTabs(vscode).filter(t => tabId(t).label === id.label).length === 1;
// Claude Code shortens a long tab label to 24 characters + "…".
function labelMatches(tabLabel, expected) {
  const l = String(tabLabel || '').trim(), e = String(expected || '').trim();
  if (!l || !e) return false;                   // nothing to compare: no identity, so no paste
  if (l === e) return true;
  const cut = /[…]$/.test(l) ? l.replace(/…+$/, '').trimEnd() : null;
  return !!cut && e.startsWith(cut);
}

let pending = null;                             // the request waiting for its turn (at most one)
let chain = Promise.resolve();

// opts: { expectLabel } = the title of the chat the ribbon shows; when the tab in front carries another title, nothing is pasted.
function jump(vscode, text, log, opts = {}) {
  return new Promise(resolve => {
    if (pending) pending.resolve({ ok: false, why: 'superseded by a newer jump' });
    const req = { vscode, text, log, opts, resolve };
    pending = req;
    chain = chain.then(() => {
      if (pending !== req) return null;         // replaced while waiting
      pending = null;
      return run(req).then(resolve, e => resolve({ ok: false, why: String(e && e.message || e) }));
    });
  });
}

async function run({ vscode, text, log, opts }) {
  const needle = findText(text);
  if (!needle) return { ok: false, why: 'empty message' };
  if (!(opts && opts.allowPaste === true)) {
    vscode.window.setStatusBarMessage(OFF, 8000);
    log('jump: scrolling the chat is off (chatRibbon.scrollChatByPaste), nothing pasted');
    return { ok: false, why: 'paste is off' };
  }
  const group = chatGroup(vscode);
  if (!group) {
    vscode.window.setStatusBarMessage(NO_TAB, 5000);
    log('jump: no Claude Code chat in an editor tab, nothing pasted');
    return { ok: false, why: 'no chat tab' };
  }
  const target = tabId(group.activeTab);
  if (!isUnique(vscode, target) || !(opts && opts.expectLabel)) {
    vscode.window.setStatusBarMessage(NO_ID, 6000);
    log('jump: the chat tab cannot be told apart from another one, nothing pasted');
    return { ok: false, why: 'no positive identity' };
  }
  if (!labelMatches(target.label, opts.expectLabel)) {
    vscode.window.setStatusBarMessage(OTHER_CHAT, 5000);
    log('jump: the chat tab in front is not the chat shown in the ribbon, nothing pasted');
    return { ok: false, why: 'another chat is in front' };
  }
  // The tab in front now must be the one that was targeted (checked after each wait).
  // (same label and type, still the only chat tab with that label, still in the same editor column)
  const inFront = () => { const g = vscode.window.tabGroups.activeTabGroup; return !!g && g.viewColumn === group.viewColumn && sameTab(tabId(g.activeTab), target) && isUnique(vscode, target); };
  const abort = step => { vscode.window.setStatusBarMessage(MOVED, 5000); log(`jump: the targeted chat tab was no longer in front (${step}), nothing pasted`); return { ok: false, why: 'focus moved' }; };

  let saved = null;
  try { saved = await vscode.env.clipboard.readText(); } catch { /* none */ }
  await vscode.env.clipboard.writeText(needle);
  try {
    const name = ORDINAL[(group.viewColumn || 1) - 1];
    await vscode.commands.executeCommand(name ? `workbench.action.focus${name}EditorGroup` : 'workbench.action.focusActiveEditorGroup');
    await wait(200);
    if (!inFront()) return abort('after focusing the group');
    await vscode.commands.executeCommand('editor.action.webvieweditor.showFind');
    await wait(150);
    if (!inFront()) return abort('after opening find');
    if (!inFront()) return abort('right before the paste');
    // Another program may have written the clipboard since the copy above (seen on a test PC): then nothing is pasted.
    let now = null;
    try { now = await vscode.env.clipboard.readText(); } catch { /* unreadable: treated as changed */ }
    if (now !== needle) { vscode.window.setStatusBarMessage(CLIP_CHANGED, 5000); log('jump: the clipboard changed before the paste, nothing pasted'); return { ok: false, why: 'clipboard changed' }; }
    await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
    await wait(150);
    if (!inFront()) return abort('after the paste');
    await vscode.commands.executeCommand('editor.action.webvieweditor.findNext');
    // The first search right after the find box opens does not scroll the chat (seen with Claude Code 2.1.339): ask once
    // more and step back, which ends on the same match and has scrolled to it.
    await wait(400);
    if (!inFront()) return abort('before the second search');
    await vscode.commands.executeCommand('editor.action.webvieweditor.findNext');
    await wait(150);
    await vscode.commands.executeCommand('editor.action.webvieweditor.findPrevious');
    log(`jump: searched ${needle.length} chars`);
    return { ok: true };
  } catch (e) {
    log(`jump failed: ${e && e.name || 'error'}`);
    return { ok: false, why: String(e && e.message || e) };
  } finally {
    await wait(300);
    // Only the text this code wrote is replaced: something the reader copied meanwhile stays.
    try { if (saved != null && (await vscode.env.clipboard.readText()) === needle) await vscode.env.clipboard.writeText(saved); } catch { /* clipboard unavailable */ }
  }
}

// The host resolves every text from rows it sent (index into the shown chat); the page never supplies text to copy or paste.
async function handle(m, { vscode, log, post, expectLabel, allowPaste }) {
  if (m.type === 'jump') {
    const r = await jump(vscode, m.text, log, { expectLabel, allowPaste });
    post({ type: 'jumped', i: m.i, ...r });
    return true;
  }
  if (m.type === 'copy') {
    await vscode.env.clipboard.writeText(String(m.text || ''));
    vscode.window.setStatusBarMessage('Chat Ribbon: copied', 1500);
    return true;
  }
  return false;
}

module.exports = { handle, jump, findText, chatGroup, labelMatches };
