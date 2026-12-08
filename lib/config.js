// Settings reader. The settings live under "chatRibbon.*". The old "housePanel.*" keys (from the extension's earlier name)
// are still read: a key set under chatRibbon wins; otherwise a key set under housePanel is used; otherwise the default.
// "Set" means set by the user in any scope (user, workspace, folder, language), not just declared with a default.
'use strict';

const SCOPES = ['globalValue', 'workspaceValue', 'workspaceFolderValue', 'globalLanguageValue', 'workspaceLanguageValue', 'workspaceFolderLanguageValue'];

function isSet(info) { return !!info && SCOPES.some(k => info[k] !== undefined); }

// These two name files that are read (and, for the decision file, appended to): only your own (user or machine) value counts,
// never one a folder's .vscode/settings.json carries. package.json gives them "scope": "machine"; this is the second lock.
const USER_ONLY = ['projectsDir', 'decisionFile'];

function getSetting(vscode, name) {
  const n = vscode.workspace.getConfiguration('chatRibbon');
  const o = vscode.workspace.getConfiguration('housePanel');
  if (USER_ONLY.includes(name) && typeof n.inspect === 'function') {
    const a = n.inspect(name) || {}, b = (typeof o.inspect === 'function' && o.inspect(name)) || {};
    if (a.globalValue !== undefined) return a.globalValue;
    if (b.globalValue !== undefined) return b.globalValue;
    return a.defaultValue;
  }
  if (typeof n.inspect === 'function') {
    if (isSet(n.inspect(name))) return n.get(name);
    if (typeof o.inspect === 'function' && isSet(o.inspect(name))) return o.get(name);
    return n.get(name);
  }
  const v = n.get(name);
  return v !== undefined ? v : o.get(name);
}

// True when a change event touches the setting under either name.
function affects(e, name) { return e.affectsConfiguration('chatRibbon.' + name) || e.affectsConfiguration('housePanel.' + name); }

module.exports = { getSetting, affects, isSet };
