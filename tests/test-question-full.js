// A question is rendered in full in the COLLAPSED turn, both
// an AskUserQuestion card and a reply text that asks something. Renders media/rail.js against a
// minimal fake DOM. Red control: a mutant of media/rail.js that clips the card question must fail.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const rail = require(path.join(__dirname, '..', 'lib', 'rail.js'));
const ts = s => `2026-10-20T15:00:${String(s).padStart(2, '0')}Z`;
const long = (tag) => `${tag} ` + Array.from({ length: 60 }, (_, k) => `word${k}`).join(' ') + ' END-OF-' + tag + '?';
const QASK = long('ASKCARD'), QTEXT = long('REPLYQ');
const lines = [
  JSON.stringify({ type: 'user', timestamp: ts(1), message: { role: 'user', content: 'go' } }),
  JSON.stringify({ type: 'assistant', timestamp: ts(2), message: { role: 'assistant', content: [{ type: 'text', text: 'Did the first part.\n\n' + QTEXT }] } }),
  JSON.stringify({ type: 'assistant', timestamp: ts(3), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'AskUserQuestion',
    input: { questions: [{ question: QASK, header: 'H', options: [{ label: 'Yes' }, { label: 'No' }] }] } }] } }),
  // A later turn, so the turn above renders COLLAPSED (the newest turn opens by itself).
  JSON.stringify({ type: 'user', timestamp: ts(4), message: { role: 'user', content: 'next' } }),
  JSON.stringify({ type: 'assistant', timestamp: ts(5), message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } }),
];

function render(webview) {
  const els = {};
  const el = id => els[id] || (els[id] = { innerHTML: '', textContent: '', className: '', scrollTop: 0, scrollHeight: 0, clientHeight: 0,
    addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, classList: { add() {}, remove() {}, toggle() {} } });
  let onMsg = null;
  const ctx = {
    acquireVsCodeApi: () => ({ getState: () => ({}), setState() {}, postMessage() {} }),
    document: { getElementById: el, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    window: { addEventListener: (t, f) => { if (t === 'message') onMsg = f; } },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, requestAnimationFrame: () => 0, console,
  };
  ctx.window.document = ctx.document;
  vm.runInNewContext(fs.readFileSync(webview, 'utf8'), ctx);
  const data = rail.parseLines(lines);
  onMsg({ data: { type: 'data', sessions: [], file: 'x.jsonl', pinned: false, data } });
  return Object.values(els).map(e => e.innerHTML).join('\n');
}

const plain = s => s.replace(/<[^>]+>/g, '');
const LIVE = path.join(__dirname, '..', 'media', 'rail.js');
const html = render(LIVE);
ok('collapsed: the AskUserQuestion text is shown to its last word', plain(html).includes('END-OF-ASKCARD?'));
ok('collapsed: a question inside reply text is shown to its last word', plain(html).includes('END-OF-REPLYQ?'));
ok(`question is ${QASK.length} chars (>= 400) so a clip would cut it`, QASK.length >= 400 && QTEXT.length >= 400);

// Red control: clip the card question to 260 chars (the old behaviour) and the arm must go red.
const liveSrc = fs.readFileSync(LIVE, 'utf8');
const mutSrc = liveSrc.replace("md(String(q.question || '').slice(0, 12000))", "md(String(q.question || '').slice(0, 260))");
const mutFile = path.join(require('os').tmpdir(), 'rail-clip-mutant-' + process.pid + '.js');
fs.writeFileSync(mutFile, mutSrc);
const old = plain(render(mutFile));
fs.rmSync(mutFile, { force: true });
ok('mutation applied', mutSrc !== liveSrc);
ok('RED CONTROL: a clipped card question loses its last word', !old.includes('END-OF-ASKCARD?'));

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
