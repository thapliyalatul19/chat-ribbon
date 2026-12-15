// The "when" conditions of the five keys, evaluated against the conditions measured in a real window at each focus spot
// (tests/fixtures/keybinding-contexts.json). The keys must fire with a Claude Code chat focused (side bar or editor tab)
// and must not fire in a text editor, the terminal, an input box or a list.
// A small evaluator of the "when" language: || && ! () == and context names. && binds tighter than ||.
'use strict';
const pkg = require('../package.json');
const data = require('./fixtures/keybinding-contexts.json');

let passed = 0, failed = 0;
const ok = (n, c, i) => { (c ? passed++ : failed++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i && !c ? '  got ' + i : ''}`); };

function evaluate(expr, names, sets = {}) {
  const have = new Set(names);
  const tokens = expr.match(/\(|\)|\|\||&&|!(?!=)|==|'[^']*'|[A-Za-z][\w.\-]*/g);
  let i = 0;
  const or = () => { let v = and(); while (tokens[i] === '||') { i++; const r = and(); v = v || r; } return v; };
  const and = () => { let v = unary(); while (tokens[i] === '&&') { i++; const r = unary(); v = v && r; } return v; };
  const unary = () => {
    const t = tokens[i++];
    if (t === '!') return !unary();
    if (t === '(') { const v = or(); if (tokens[i++] !== ')') throw new Error('unbalanced: ' + expr); return v; }
    // "key not in set" / "key in set": the set is a context the extension sets (VS Code's "in" operator)
    if (tokens[i] === 'in' || tokens[i] === 'not') {
      const not = tokens[i] === 'not'; i += not ? 2 : 1;
      const list = sets[tokens[i++]] || [];
      const hit = [...have].some(x => x.startsWith(t + " == '") && list.includes(x.slice(t.length + 5, -1)));
      return not ? !hit : hit;
    }
    if (tokens[i] === '==') { i++; return have.has(`${t} == ${tokens[i++]}`); }
    // the fixtures record "!focusedView" when no view is focused; any other bare name is true only when it was measured
    if (/^config./.test(t)) return true;                       // a setting the extension reads: on by default
    if (t === 'focusedView') return !have.has('!focusedView');
    return have.has(t);
  };
  const v = or();
  if (i !== tokens.length) throw new Error('not read to the end: ' + expr);
  return v;
}

ok('evaluator: && binds tighter than ||', evaluate('a || b && c', ['a']) === true && evaluate('(a || b) && c', ['a']) === false);

const keys = pkg.contributes.keybindings;
ok('five keys, all with the same condition', keys.length === 5 && new Set(keys.map(k => k.when)).size === 1);
const when = keys[0].when;
for (const s of data.spots) ok(`${s.spot}: keys ${s.keysShouldFire ? 'fire' : 'are left alone'}`, evaluate(when, s.true) === s.keysShouldFire, String(evaluate(when, s.true)));

// Spots not in the measured list, built from measured ones.
const spot = n => data.spots.find(s => s.spot === n).true;
ok('the chat tab\'s own find box (where "Jump to in chat" leaves the cursor): keys still fire',
  evaluate(when, spot('chat-editor-tab-input').filter(x => x !== 'editorAreaFocus').concat('inputFocus', 'webviewFindWidgetVisible', 'webviewFindWidgetFocused')));
ok('no Claude Code view in sight and no chat tab: keys are left alone',
  !evaluate(when, spot('chat-sidebar-input').filter(x => !/claude/i.test(x))));

// Another extension's own side-bar page. Measured in a real window: with its text box focused VS Code reports the same
// conditions as for Claude's box, except which container is open. The extension lists those containers itself.
let foreign = { containers: () => [] };
try { foreign = require('../lib/foreign-views'); } catch { /* the checks below then fail */ }
const ext = (id, views) => ({ id, packageJSON: { contributes: { views } } });
const web = id => [{ type: 'webview', id }];
const list = foreign.containers([
  ext('testbox.sidebars', { sidebarleft: web('sidebars.left'), sidebarright: web('sidebars.right') }),
  ext('some.tree', { explorer: [{ id: 'a.tree' }], treeOnly: [{ id: 'b.tree' }] }),
  ext('some.scmpage', { scm: web('c.page') }),
  ext('Anthropic.claude-code', { 'claude-sidebar-secondary': web('claudeVSCodeSidebarSecondary') }),
  ext('thapliyalatul19.chat-ribbon', { chatRibbon: web('chatRibbon.promptRail') }),
]);
ok('containers with another extension\'s page are listed; trees, Claude Code and the ribbon are not',
  JSON.stringify(list) === JSON.stringify(['workbench.view.extension.sidebarleft', 'workbench.view.extension.sidebarright', 'workbench.view.scm']), JSON.stringify(list));
const sets = { 'chatRibbon.foreignWebviews': list };
const bare = spot('chat-sidebar-input').filter(x => !/^active(Viewlet|Auxiliary|Panel) /.test(x));
for (const [label, extra] of [
  ['left side bar', "activeViewlet == 'workbench.view.extension.sidebarleft'"],
  ['right side bar', "activeAuxiliary == 'workbench.view.extension.sidebarright'"],
  ['panel', "activePanel == 'workbench.view.extension.sidebarleft'"],
  ['Source Control view', "activeViewlet == 'workbench.view.scm'"],
]) ok(`text box of another extension's page, ${label}: keys are left alone`, !evaluate(when, bare.concat(extra), sets));
for (const s of data.spots) ok(`${s.spot}, with another extension's page installed: unchanged`, evaluate(when, s.true, sets) === s.keysShouldFire);
ok('Claude box with a tree-only container open beside it: keys still fire',
  evaluate(when, bare.concat("activeViewlet == 'workbench.view.extension.treeOnly'"), sets));

// 0.3.8: an add-on may put its own page into the Chat Ribbon container (docs/API.md). Until 0.3.7 that listed the ribbon's
// own container, so with the Ribbon open the keys did nothing in a side-bar chat. The ribbon's container is never listed.
const withAddon = foreign.containers([
  ext('some.addon', { chatRibbon: web('addon.page') }),
  ext('testbox.sidebars', { sidebarleft: web('sidebars.left') }),
]);
ok('an add-on page inside the Chat Ribbon container: that container is not listed', JSON.stringify(withAddon) === JSON.stringify(['workbench.view.extension.sidebarleft']), JSON.stringify(withAddon));
const addonSets = { 'chatRibbon.foreignWebviews': withAddon };
for (const [label, extra] of [
  ['Chat Ribbon in the left side bar', "activeViewlet == 'workbench.view.extension.chatRibbon'"],
  ['Chat Ribbon in the right side bar', "activeAuxiliary == 'workbench.view.extension.chatRibbon'"],
  ['Chat Ribbon in the panel', "activePanel == 'workbench.view.extension.chatRibbon'"],
]) ok(`side-bar Claude box focused, ${label} open, an add-on page in it: keys fire`, evaluate(when, bare.concat(extra), addonSets));
ok('with that add-on installed, another extension\'s own side-bar page still leaves the keys alone',
  !evaluate(when, bare.concat("activeViewlet == 'workbench.view.extension.sidebarleft'"), addonSets));

console.log(`\nkeybindings: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
