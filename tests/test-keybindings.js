// The "when" conditions of the five keys, evaluated against the conditions measured in a real window at each focus spot
// (tests/fixtures/keybinding-contexts.json). The keys must fire with a Claude Code chat focused (side bar or editor tab)
// and must not fire in a text editor, the terminal, an input box or a list.
// A small evaluator of the "when" language: || && ! () == and context names. && binds tighter than ||.
'use strict';
const pkg = require('../package.json');
const data = require('./fixtures/keybinding-contexts.json');

let passed = 0, failed = 0;
const ok = (n, c, i) => { (c ? passed++ : failed++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i && !c ? '  got ' + i : ''}`); };

function evaluate(expr, names) {
  const have = new Set(names);
  const tokens = expr.match(/\(|\)|\|\||&&|!(?!=)|==|'[^']*'|[A-Za-z][\w.\-]*/g);
  let i = 0;
  const or = () => { let v = and(); while (tokens[i] === '||') { i++; const r = and(); v = v || r; } return v; };
  const and = () => { let v = unary(); while (tokens[i] === '&&') { i++; const r = unary(); v = v && r; } return v; };
  const unary = () => {
    const t = tokens[i++];
    if (t === '!') return !unary();
    if (t === '(') { const v = or(); if (tokens[i++] !== ')') throw new Error('unbalanced: ' + expr); return v; }
    if (tokens[i] === '==') { i++; return have.has(`${t} == ${tokens[i++]}`); }
    // the fixtures record "!focusedView" when no view is focused; any other bare name is true only when it was measured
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

console.log(`\nkeybindings: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
