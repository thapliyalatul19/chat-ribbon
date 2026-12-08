// A question is shown in full: both an AskUserQuestion card and a reply text that asks something.
// Runs the shipped media/rail.js in a real browser (headless Chrome or Edge). RED arm: a copy of rail.js that clips the
// card question to 100 characters must fail the same check. No browser found: prints SKIPPED, exits 0 (a skip is not a pass).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const { railPage, root } = require('./pagebuilder');
const rail = require('../lib/rail');

if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const ts = s => `2026-03-02T15:00:${String(s).padStart(2, '0')}Z`;
const long = tag => `${tag} ` + Array.from({ length: 60 }, (_, k) => `word${k}`).join(' ') + ' END-OF-' + tag + '?';
const QASK = long('ASKCARD'), QTEXT = long('REPLYQ');
const lines = [
  JSON.stringify({ type: 'user', timestamp: ts(1), message: { role: 'user', content: 'go' } }),
  JSON.stringify({ type: 'assistant', timestamp: ts(2), message: { role: 'assistant', content: [{ type: 'text', text: 'Did the first part.\n\n' + QTEXT }] } }),
  JSON.stringify({ type: 'assistant', timestamp: ts(3), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'AskUserQuestion',
    input: { questions: [{ question: QASK, header: 'H', options: [{ label: 'Yes' }, { label: 'No' }] }] } }] } }),
  JSON.stringify({ type: 'user', timestamp: ts(4), message: { role: 'user', content: 'next' } }),
  JSON.stringify({ type: 'assistant', timestamp: ts(5), message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } }),
];
const r = rail.parseLines(lines);
r.prompts.forEach(p => { p.tid = 'turn-' + p.index; });
const msg = { type: 'data', sessions: [], file: 'demo.jsonl', pinned: false, data: { files: ['demo.jsonl'], title: 'Demo', prompts: r.prompts, open: r.open }, error: null };

const after = `(async function(){ try {
  window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg)} }));
  await new Promise(r => setTimeout(r, 80));
  const t = document.getElementById('rail').textContent;
  document.getElementById('out').textContent = JSON.stringify({ ask: t.includes('END-OF-ASKCARD?'), text: t.includes('END-OF-REPLYQ?'), qcards: document.querySelectorAll('#rail .qcard').length });
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ err: String(e) }); } })();`;

const real = runPage(railPage({ after }), 390, 700);
ok('the whole AskUserQuestion text is on the page (to its last word)', real.ask === true);
ok('the whole question asked in a reply is on the page (to its last word)', real.text === true);
ok('the ask is drawn as a question card', real.qcards >= 1);

// RED arm: clip the card question.
const src = fs.readFileSync(path.join(root, 'media/rail.js'), 'utf8');
const target = 'md(String(q.question || \'\').slice(0, 12000))';
ok('mutant target present (the mutant can differ)', src.includes(target));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qfull-'));
fs.writeFileSync(path.join(dir, 'rail.js'), src.replace(target, 'md(String(q.question || \'\').slice(0, 100))'));
const mut = runPage(railPage({ after, js: path.join(dir, 'rail.js') }), 390, 700);
ok('RED arm: a rail that clips the card question fails the first check', mut.ask === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
