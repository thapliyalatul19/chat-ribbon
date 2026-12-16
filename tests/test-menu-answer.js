// A waiting menu question (AskUserQuestion) must not look answerable in the ribbon.
// Found 2026-12-15: the options of a waiting menu were drawn as buttons. The ribbon cannot press Claude Code's question box
// (no command reaches its buttons), and with "scrolling the chat" off (the default) a click did nothing at all, so a
// person who clicked an option got no answer and no word why. Now: the card says "Answer in the chat" before any click,
// the options are plain labels, and only when scrolling is on is there one button that scrolls the chat to the question.
// Real page in headless Chrome or Edge (no browser: prints SKIPPED, exits 0 - a skip is not a pass).
// RED arm: a rail.js that draws the options as buttons again fails the "no option is a button" check.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const rail = require('../lib/rail');
const fake = require('./fake-vscode');
const { findBrowser, runPage } = require('./browser');
const { railPage, root } = require('./pagebuilder');

let pass = 0, fail = 0, skipped = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i !== undefined ? '  - ' + JSON.stringify(i).slice(0, 300) : ''}`); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-menu-'));
const iso = ms => new Date(ms).toISOString();
const workspace = path.join(tmp, 'ws'), projects = path.join(tmp, 'projects');
fs.mkdirSync(workspace, { recursive: true });
const dir = path.join(projects, rail.projectDirName(workspace));
fs.mkdirSync(dir, { recursive: true });
const now = Date.now();
const recs = [
  { type: 'user', timestamp: iso(now - 240000), message: { role: 'user', content: 'start the server' } },
  { type: 'assistant', timestamp: iso(now - 180000), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'm1', name: 'AskUserQuestion',
    input: { questions: [{ question: 'Which port should the server use?', header: 'Port', options: [{ label: '80' }, { label: '8080' }] }] } }] } },
];
fs.writeFileSync(path.join(dir, 'menu.jsonl'), recs.map(r => JSON.stringify(r)).join('\n') + '\n');

// The host's own message, once with scrolling off and once on.
function hostMsg(paste) {
  const h = fake.start({ workspace, chatLabel: 'x', settings: { 'chatRibbon.projectsDir': projects, 'chatRibbon.scrollChatByPaste': paste } });
  const m = h.open('chatRibbon.promptRail').last('data');
  h.dispose();
  return m;
}
const off = hostMsg(false), on = hostMsg(true);
ok('the host tells the page whether scrolling the chat is on (off)', off && off.jumpOn === false, off && off.jumpOn);
ok('the host tells the page whether scrolling the chat is on (on)', on && on.jumpOn === true, on && on.jumpOn);
ok('the waiting menu is in the host data', off.data.prompts.some(p => (p.questions || []).some(q => q.source === 'ask' && q.answer == null)));

// What the page shows for the waiting card.
const probe = msg => `(async function(){ try {
  window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg).replace(/<\/script/gi, '<\\/script')} }));
  await new Promise(r => setTimeout(r, 120));
  const cards = [...document.querySelectorAll('#rail .qcard.is-open')];
  const c = cards[0];
  const btn = c ? c.querySelectorAll('button') : [];
  const before = c ? c.textContent : '';                    // read BEFORE any click: the card must say it unprompted
  let b = c && c.querySelector('button[data-act="goto-q"]'); if (b) b.click();
  document.getElementById('out').textContent = JSON.stringify({
    cards: cards.length, buttons: btn.length, text: before,
    labels: c ? [...c.querySelectorAll('.pill')].map(x => x.textContent.trim()) : [],
    pillButtons: c ? c.querySelectorAll('button.pill').length : -1,
    posted: window.__posted.filter(m => m.type === 'jump') });
} catch (e) { document.getElementById('out').textContent = JSON.stringify({ err: String(e) }); } })();`;

if (!findBrowser()) { skipped++; console.log('SKIPPED: no Chrome or Edge found (set CHROME_PATH). Page checks did not run.'); }
else {
  const a = runPage(railPage({ after: probe(off) }), 390, 700);
  ok('off: one waiting card is drawn', a.cards === 1, a);
  ok('off: no option is a button (nothing there can be clicked)', a.buttons === 0 && a.pillButtons === 0, a);
  ok('off: both options are still shown, as plain labels', a.labels.includes('80') && a.labels.includes('8080'), a.labels);
  ok('off: the card says to answer in the chat, with no click needed', /Answer in the chat/.test(a.text), a.text);
  ok('off: it also says the ribbon cannot press the question box', /ribbon cannot (press|answer)/i.test(a.text), a.text);

  const b = runPage(railPage({ after: probe(on) }), 390, 700);
  ok('on: no option is a button', b.pillButtons === 0, b);
  ok('on: exactly one button, the one that scrolls the chat to the question', b.buttons === 1, b);
  ok('on: the card says to answer in the chat', /Answer in the chat/.test(b.text), b.text);
  const j = (b.posted || [])[0];
  ok('on: that button posts one jump with the question index, no text', j && j.q === 0 && Number.isInteger(j.i) && !('text' in j), b.posted);

  // RED arm: the old card, options as buttons.
  const src = fs.readFileSync(path.join(root, 'media/rail.js'), 'utf8');
  const target = 'const pills = (q.options';
  if (!src.includes(target)) { ok('mutant target present (the RED arm can differ)', false); }
  else {
    const mdir = fs.mkdtempSync(path.join(os.tmpdir(), 'menu-mut-'));
    const mutant = src.replace(/function questionCard\(q, p, pinned\) \{[\s\S]*?\n  \}\n/, m => m.replace(/const pills = [\s\S]*?\.join\(''\);/, 'const pills = (q.options || []).map(o => `<button class="pill" data-act="goto-q" data-key="${esc(key)}">${esc(o)}</button>`).join(\'\');'));
    fs.writeFileSync(path.join(mdir, 'rail.js'), mutant);
    const m = runPage(railPage({ after: probe(off), js: path.join(mdir, 'rail.js') }), 390, 700);
    ok('RED arm: a rail that draws the options as buttons fails the "no option is a button" check', m.pillButtons > 0, m);
  }
}

console.log(`\n${pass} passed, ${fail} failed${skipped ? ', ' + skipped + ' skipped' : ''}`);
process.exit(fail ? 1 : 0);
