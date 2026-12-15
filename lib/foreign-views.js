// The side-bar and panel containers that hold ANOTHER extension's web page. With the cursor in a text box of such a page VS
// Code reports the same conditions as for the Claude Code chat's own box, so the five keys are switched off while one of
// these containers is open (package.json: "activeViewlet not in chatRibbon.foreignWebviews", and the two like it).
// A view the user has dragged into another container is not seen here: VS Code does not tell extensions where it went.
// The Chat Ribbon's own container is never listed, even when an add-on puts its page there (0.3.8; until 0.3.7 that page
// switched the keys off in a side-bar chat whenever the Ribbon was open). Known limit: a text box on such an add-on page
// looks like the chat box to VS Code, so the keys would move the ribbon while you type there. Add-on pages in this
// container should not have a text box (docs/API.md).
'use strict';

const OWN = new Set(['anthropic.claude-code', 'thapliyalatul19.chat-ribbon']);
const OWN_CONTAINER = 'chatRibbon';
const BUILT_IN = { explorer: 'workbench.view.explorer', scm: 'workbench.view.scm', debug: 'workbench.view.debug',
  test: 'workbench.view.testing', remote: 'workbench.view.remote' };

function containers(extensions) {
  const out = new Set();
  for (const e of extensions || []) {
    if (OWN.has(String(e.id).toLowerCase())) continue;
    const views = e.packageJSON && e.packageJSON.contributes && e.packageJSON.contributes.views;
    for (const [name, list] of Object.entries(views || {})) {
      if (name === OWN_CONTAINER) continue;
      if (Array.isArray(list) && list.some(v => v && v.type === 'webview')) out.add(BUILT_IN[name] || `workbench.view.extension.${name}`);
    }
  }
  return [...out].sort();
}

// Tell VS Code the list, now and whenever an extension is added or removed.
function register(vscode, subscriptions) {
  const set = () => void vscode.commands.executeCommand('setContext', 'chatRibbon.foreignWebviews', containers(vscode.extensions && vscode.extensions.all));
  set();
  if (vscode.extensions && vscode.extensions.onDidChange) subscriptions.push(vscode.extensions.onDidChange(set));
}

module.exports = { containers, register };
