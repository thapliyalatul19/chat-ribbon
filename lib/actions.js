// Panel actions: extension.js routes webview messages here. Never presses Enter and never types
// into the chat box: it only copies text and scrolls the chat to a message.
'use strict';

const wait = ms => new Promise(r => setTimeout(r, ms));

// "Jump to in chat" . Claude Code has no scroll-to-message command; its chat tab does
// enable VS Code's find box (enableFindWidget, measured in its extension.js 2.1.280). So: focus the
// chat, open find, paste the start of the message; find scrolls to it. Your clipboard is
// put back afterwards.
const findText = s => (String(s || '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || '').slice(0, 80);

async function jump(vscode, text, log) {
  const needle = findText(text);
  if (!needle) return { ok: false, why: 'empty message' };
  let saved = null;
  try { saved = await vscode.env.clipboard.readText(); } catch { /* none */ }
  await vscode.env.clipboard.writeText(needle);
  try {
    await vscode.commands.executeCommand('claude-vscode.focus');
    await wait(200);
    await vscode.commands.executeCommand('editor.action.webvieweditor.showFind');
    await wait(150);
    await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
    await wait(150);
    await vscode.commands.executeCommand('editor.action.webvieweditor.findNext');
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

module.exports = { handle, jump, findText };
