// Feature 3 (view): the Chats waiting on you page in a real browser at 390 and 1280 px: rows, click posts the id,
// long text clipped inside the width, the empty state, and text shown as text (never as HTML).
// RED arm: a copy of waiting.js that writes the question with innerHTML must fail the text-is-text check.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { findBrowser, runPage } = require('./browser');
const root = path.join(__dirname, '..');
if (!findBrowser()) { console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). 0 checks ran.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };
const read = f => fs.readFileSync(f, 'utf8');

function page(jsFile, steps) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${read(path.join(root, 'tests/fixtures/theme.css'))}\n${read(path.join(root, 'media/waiting.css'))}</style></head><body><div id="root"></div>` +
    `<script>window.__posted=[];window.acquireVsCodeApi=()=>({getState:()=>({}),setState(){},postMessage(m){window.__posted.push(m)}});</script>` +
    `<script>${read(jsFile)}</script><script>${steps}</script><pre id="out"></pre></body></html>`;
}
const rows = [
  { id: 'aaaa1111', project: 'invented-app', question: 'Should I update the docs for the new export option?', full: 'Should I update the docs for the new export option?', waited: '10 min' },
  { id: 'bbbb2222', project: 'a-project-with-a-very-long-folder-name-that-must-not-push-the-row-wider-than-the-panel', question: 'Which port do you want the dev server on, and should I also change the firewall rule that has been blocking it since the last release? ' + 'more words '.repeat(20), full: 'x', waited: '3 h' },
  { id: 'cccc3333', project: 'p', question: 'Is <b id="boom">this</b> bold? <img src=x onerror="document.title=1">', full: 'x', waited: '2 d' },
];
const STEPS = `(async function(){ try {
  const post = d => { window.dispatchEvent(new MessageEvent('message', { data: d })); return new Promise(r => setTimeout(r, 50)); };
  const $$ = s => [...document.querySelectorAll(s)];
  const res = {};
  res.ready = window.__posted.some(m => m.type === 'ready');
  await post({ type: 'data', rows: ${JSON.stringify(rows)} });
  res.count = $$('.row').length;
  res.first = $$('.row')[0].textContent;
  res.hasAge = $$('.age').map(a => a.textContent);
  $$('.row')[0].click(); res.posted = window.__posted.filter(m => m.type === 'open');
  res.noSide = document.documentElement.scrollWidth <= window.innerWidth + 1;
  res.rowsInside = $$('.row').every(r => r.getBoundingClientRect().right <= window.innerWidth + 1);
  res.boldTags = document.querySelectorAll('.row b, .row img').length; res.title = document.title;
  res.evilShown = $$('.row')[2].textContent.includes('<b id="boom">this</b>');
  await post({ type: 'note', text: 'VS Code cannot open this chat from here. The command to resume it is copied.' });
  res.note = (document.querySelector('.note') || {}).textContent || '';
  await post({ type: 'data', rows: [] });
  res.empty = (document.querySelector('.empty') || {}).textContent || '';
  document.getElementById('out').textContent = JSON.stringify(res);
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ scriptError: String(e && e.stack || e) }); } })();`;

for (const w of [390, 1280]) {
  const r = runPage(page(path.join(root, 'media/waiting.js'), STEPS), w, 700);
  const t = n => `${w}px: ${n}`;
  if (r.scriptError) { ok(t('page script ran'), false, r.scriptError.slice(0, 300)); continue; }
  ok(t('the view asks the host for data when it loads'), r.ready === true);
  ok(t('one row per waiting chat, with project, question and the wait'), r.count === 3 && /invented-app/.test(r.first) && /Should I update the docs/.test(r.first) && r.hasAge[0] === 'waited 10 min', r.first);
  ok(t('a click posts the chat id'), r.posted.length === 1 && r.posted[0].id === 'aaaa1111');
  ok(t('long folder names and questions stay inside the panel width'), r.noSide === true && r.rowsInside === true);
  ok(t('question text is shown as text, never run as HTML'), r.boldTags === 0 && r.title !== '1' && r.evilShown === true);
  ok(t('the note says what happened to a click'), /resume it is copied/.test(r.note));
  ok(t('the empty state says nothing is waiting'), r.empty === 'No chat is waiting on you.');
}
const js = read(path.join(root, 'media/waiting.js')).split(String.fromCharCode(13, 10)).join('\n');
const target = "b.append(top, el('div', 'kind', r.kind === 'ask' ? 'Answer requested' : 'Possible question'), el('div', 'q', r.question));";
ok('mutant target present (the mutant can differ)', js.includes(target));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-'));
fs.writeFileSync(path.join(dir, 'waiting.js'), js.replace(target, "b.append(top); const q = el('div', 'q'); q.innerHTML = r.question; b.append(q);"));
const m = runPage(page(path.join(dir, 'waiting.js'), STEPS), 390, 700);
ok('RED arm: a view that writes the question as HTML fails the text-is-text check', !m.scriptError && m.boldTags > 0);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
