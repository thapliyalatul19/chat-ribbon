// Panel actions: extension.js routes webview messages here. Never presses Enter and never types
// into the chat box: it only copies text and scrolls the chat to a message.
'use strict';

const wait = ms => new Promise(r => setTimeout(r, ms));

// "Jump to in chat" . Claude Code has no scroll-to-message command; its chat in an EDITOR TAB does
// enable VS Code's find box (enableFindWidget, measured in its extension.js 2.1.339). So: focus that
// tab, open find, paste the start of the message; find scrolls to it. Your clipboard is put back
// afterwards. A chat in a side bar has no find box: a paste there lands in its message box (seen with
// 2.1.339), so without a chat tab nothing is pasted and the status bar says why.
const findText = s => (String(s || '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || '').slice(0, 80);

// The editor group whose front tab is a Claude Code chat (the active group first), or null.
function chatGroup(vscode) {
  const groups = vscode.window.tabGroups;
  const isChat = g => !!(g && g.activeTab && g.activeTab.input && /claudeVSCodePanel/.test(String(g.activeTab.input.viewType || '')));
  if (isChat(groups.activeTabGroup)) return groups.activeTabGroup;
  return (groups.all || []).find(isChat) || null;
}
const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];
const NO_TAB = 'Chat Ribbon: the chat is scrolled only when it is in an editor tab (a side-bar chat has no find box)';

async function jump(vscode, text, log) {
  const needle = findText(text);
  if (!needle) return { ok: false, why: 'empty message' };
  const group = chatGroup(vscode);
  if (!group) {
    vscode.window.setStatusBarMessage(NO_TAB, 5000);
    log('jump: no Claude Code chat in an editor tab, nothing pasted');
    return { ok: false, why: 'no chat tab' };
  }
  let saved = null;
  try { saved = await vscode.env.clipboard.readText(); } catch { /* none */ }
  await vscode.env.clipboard.writeText(needle);
  try {
    const name = ORDINAL[(group.viewColumn || 1) - 1];
    await vscode.commands.executeCommand(name ? `workbench.action.focus${name}EditorGroup` : 'workbench.action.focusActiveEditorGroup');
    await wait(200);
    await vscode.commands.executeCommand('editor.action.webvieweditor.showFind');
    await wait(150);
    await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
    await wait(150);
    await vscode.commands.executeCommand('editor.action.webvieweditor.findNext');
    // The first search right after the find box opens does not scroll the chat (seen with Claude Code 2.1.339): ask once
    // more and step back, which ends on the same match and has scrolled to it.
    await wait(400);
    await vscode.commands.executeCommand('editor.action.webvieweditor.findNext');
    await wait(150);
    await vscode.commands.executeCommand('editor.action.webvieweditor.findPrevious');
    log(`jump: find ${JSON.stringify(needle)}`);
    return { ok: true };
  } catch (e) {
    log(`jump failed: ${e && e.message || e}`);
    return { ok: false, why: String(e && e.message || e) };
  } finally {
    await wait(300);
    if (saved != null) await vscode.env.clipboard.writeText(saved);
  }
}

async function handle(m, { vscode, log, post }) {
  if (m.type === 'jump') {
    const r = await jump(vscode, m.text, log);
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

module.exports = { handle, jump, findText, chatGroup };
