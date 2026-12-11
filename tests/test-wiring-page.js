// Wiring tests, page side: the extension is activated, the messages it really posts are captured, and they are replayed
// into the pages it really builds (its own html, scripts and css) in a headless browser. Needs Chrome or Edge.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const synthetic = require('./synthetic');
const fake = require('./fake-vscode');
const { findBrowser, runPage } = require('./browser');

if (!findBrowser()) { console.log('wiring (page): SKIPPED, no Chrome or Edge found'); process.exit(0); }

let passed = 0; const failed = [];
function t(name, cond, got) {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed.push(name); console.log('FAIL ' + name + (got !== undefined ? '\n       got ' + JSON.stringify(got) : '')); }
}

const local = u => decodeURIComponent(u.replace(/^file:\/\/\//, ''));
const inScript = s => s.replace(/<\/script/gi, '<\\/script');

// view.webview.html with its css and scripts inlined; `drive` runs after them and returns the measurements.
function page(view, vars, drive) {
  let html = view.webview.html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
  html = html.replace(/<link rel="stylesheet" href="([^"]*)">/g, (a, u) => '<style>' + fs.readFileSync(path.join(__dirname, 'fixtures/theme.css'), 'utf8') + '\n' + fs.readFileSync(local(u), 'utf8') + '</style>');
  let first = true;
  html = html.replace(/<script nonce="[^"]*" src="([^"]*)"><\/script>/g, (a, u) => {
    const stub = first ? '<script>window.__posted=[];window.acquireVsCodeApi=()=>({getState:()=>({}),setState(){},postMessage(m){window.__posted.push(m)}});</script>' : '';
    first = false;
    return stub + '<script>' + inScript(fs.readFileSync(local(u), 'utf8')) + '</script>';
  });
  const harness = `<pre id="out"></pre><script>
const V = ${inScript(JSON.stringify(vars))};
const send = m => window.dispatchEvent(new MessageEvent('message', { data: m }));
const wait = ms => new Promise(r => setTimeout(r, ms));
const $$ = s => [...document.querySelectorAll(s)];
(async () => { let out; try { out = await (${drive})(); } catch (e) { out = { error: String(e && e.stack || e) }; }
  document.getElementById('out').textContent = JSON.stringify(out); })();
</script></body>`;
  return html.replace('</body>', () => harness);
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-wirep-'));
  const workspace = path.join(tmp, 'ws'); fs.mkdirSync(workspace);
  const data = synthetic.build({ root: path.join(tmp, 'projects'), workspace });
  const h = fake.start({ workspace, settings: { 'chatRibbon.projectsDir': data.root, 'chatRibbon.decisionFile': data.decisionFile } });

  // ---- the ribbon ----
  const rail = h.open('chatRibbon.promptRail');
  const msg = rail.last('data');
  rail.receive({ type: 'navSelect', index: 30 });
  await h.run('chatRibbon.nextPrompt');
  const select = rail.last('select') || { type: 'select', index: -1 };
  await h.providers.get('chatRibbon.promptRail').nav.idle();

  const r = runPage(page(rail, { msg, select }, `async () => {
    const o = {};
    send(V.msg); await wait(100);
    o.turns = $$('#rail .turn').length;
    o.times = $$('#rail .turn .stamp .when').length;
    send(V.select); await wait(50);
    o.sel = $$('#rail .turn.sel').map(t => t.dataset.i);
    const f = document.getElementById('filter');
    const type = v => { f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); };
    type('footer'); await wait(50);
    o.hitTurns = $$('#rail .turn').length;
    o.marks = $$('#rail mark.hit').length;
    o.counter = document.getElementById('hits').textContent;
    type('zebra-no-such-word'); await wait(50);
    o.noHit = { turns: $$('#rail .turn').length, text: document.getElementById('rail').textContent.trim(), counter: document.getElementById('hits').textContent };
    type(''); await wait(50);
    o.back = $$('#rail .turn').length;
    o.selAfterSearch = $$('#rail .turn.sel').map(t => t.dataset.i);
    const withFiles = V.msg.data.prompts.find(p => p.details && p.details.files.length);
    const det = () => document.querySelector('#rail .turn[data-i="' + withFiles.index + '"] .det');
    o.detClosed = det().querySelector('.detbody').hidden;
    det().querySelector('.detbtn').click(); await wait(50);
    o.detOpen = !det().querySelector('.detbody').hidden;
    o.detText = det().querySelector('.detbody').textContent;
    send(V.msg); await wait(50);
    o.detStays = !det().querySelector('.detbody').hidden;
    det().querySelector('.detbtn').click(); await wait(20);
    o.detShut = det().querySelector('.detbody').hidden;
    document.querySelector('#rail .turn[data-i="40"] .stamp').click(); await wait(20);
    type('prompt'); await wait(30); type(''); await wait(30);
    o.clickSel = $$('#rail .turn.sel').map(t => t.dataset.i);
    o.bar = $$('#ledger .lrow').map(x => x.dataset.id);
    const ans = document.querySelector('#ledger .lrow[data-id="walk-2"] button.ans'); if (ans) ans.click();
    o.posted = window.__posted.map(m => m.type);
    let leaked = 0; window.addEventListener('keydown', e => { if (e.altKey && e.shiftKey) leaked++; });   // VS Code forwards keys from here
    window.__posted.length = 0;
    for (const [name, code] of [['ArrowDown', 'ArrowDown'], ['ArrowUp', 'ArrowUp'], ['Home', 'Home'], ['End', 'End'], ['G', 'KeyG']]) {
      const init = { altKey: true, shiftKey: true, code, bubbles: true, cancelable: true }; init['key'] = name;
      document.querySelector('#rail .turn').dispatchEvent(new KeyboardEvent('keydown', init));
    }
    o.navKeys = window.__posted.filter(m => m.type === 'navKey').map(m => m.op);
    o.leaked = leaked;
    window.__posted.length = 0; leaked = 0;
    const inBox = new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'Home', ['key']: 'Home', bubbles: true, cancelable: true });
    document.getElementById('filter').dispatchEvent(inBox);
    o.box = { moved: window.__posted.length, leaked, defaultKept: !inBox.defaultPrevented };
    return o;
  }`), 900, 700);
  if (r.error) console.log(r.error);
  t('ribbon page: all 47 turns drawn, each with a time', r.turns === 47 && r.times === 47, { turns: r.turns, times: r.times });
  t('ribbon page: the select message of the keyboard command highlights that turn', JSON.stringify(r.sel) === '["31"]', r.sel);
  t('ribbon page: search narrows, marks and counts', r.hitTurns > 0 && r.hitTurns < 47 && r.marks > 0 && /^1 of \d+$/.test(r.counter), { n: r.hitTurns, marks: r.marks, counter: r.counter });
  t('ribbon page: search with no hit says so; clearing brings all back', r.noHit && r.noHit.turns === 0 && /Nothing matches/.test(r.noHit.text) && r.back === 47, { noHit: r.noHit, back: r.back });
  t('ribbon page: the selected prompt stays highlighted after a search', JSON.stringify(r.selAfterSearch) === '["31"]', r.selAfterSearch);
  t('ribbon page: Details opens, shows tools and files, survives a redraw, closes', r.detClosed === true && r.detOpen && /Edit/.test(r.detText) && /src\//.test(r.detText) && r.detStays && r.detShut, { c: r.detClosed, o: r.detOpen, s: r.detStays, x: r.detShut });
  t('ribbon page: a clicked turn stays selected after a redraw', JSON.stringify(r.clickSel) === '["40"]', r.clickSel);
  t('ribbon page: the Waiting on you bar draws and its button posts the answer', JSON.stringify(r.bar) === '["walk-1","walk-2","walk-3"]' && (r.posted || []).includes('answerDecision') && r.posted.includes('navSelect'), { bar: r.bar, posted: r.posted });

  t('ribbon page: Alt+Shift keys pressed inside the ribbon ask for the move, and are not passed on a second time', JSON.stringify(r.navKeys) === '["next","prev","first","last","goto"]' && r.leaked === 0, { navKeys: r.navKeys, leaked: r.leaked });

  t('ribbon page: Alt+Shift+Home in the Search box stays in the box (no move, not passed on, the box keeps its own meaning)', r.box && r.box.moved === 0 && r.box.leaked === 0 && r.box.defaultKept, r.box);

  // ---- the decisions view: the real host answers each click ----
  const dec = h.open('chatRibbon.decisions');
  const first = dec.last('data');
  const states = [first];
  for (const [id, text] of [['walk-1', 'publish'], ['walk-2', 'Blue'], ['walk-3', 'no']]) {
    dec.receive({ type: 'answer', id, text });
    states.push(dec.last('result'), dec.last('data'));
  }
  const d = runPage(page(dec, { states }, `async () => {
    const o = {};
    const first = V.states[0];
    send(first); await wait(100);
    const sect = () => document.querySelector('details.sect');
    o.openAtStart = sect().open;
    o.count = sect().querySelector('summary').textContent;
    const ta = document.querySelector('textarea'); ta.focus(); ta.value = 'half typed'; ta.dispatchEvent(new Event('input'));
    const done = document.querySelector('details.done'); done.open = true; await wait(50);
    send(first); await wait(50);                      // the 5 s refresh with nothing new
    let out = 0; window.addEventListener('keydown', e => { if (e.altKey && e.shiftKey) out++; });   // VS Code forwards keys from here
    document.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'ArrowDown', ['key']: 'ArrowDown', bubbles: true, cancelable: true }));
    o.boxLeaked = out;
    o.focusKept = !!document.activeElement && document.activeElement.tagName === 'TEXTAREA';
    o.draft = document.querySelector('textarea').value;
    o.doneStaysOpen = document.querySelector('details.done').open;
    document.querySelector('button.opt').click(); await wait(20);
    o.posted = window.__posted.filter(m => m.type === 'answer');
    for (const m of V.states.slice(1)) { send(m); await wait(40); }
    await wait(2100);                                 // the answered card folds 2 s after the save
    o.openAtEnd = sect().open;
    o.countEnd = sect().querySelector('summary').textContent;
    return o;
  }`), 600, 700);
  if (d.error) console.log(d.error);
  t('decisions page: opens itself with 3 questions; an option button posts the answer', d.openAtStart === true && /\(3\)/.test(d.count) && d.posted.length === 1 && d.posted[0].id === 'walk-1', { open: d.openAtStart, count: d.count, posted: d.posted });
  t('decisions page: Alt+Shift keys typed in the answer box are not passed on to the ribbon keys', d.boxLeaked === 0, d.boxLeaked);
  t('decisions page: a refresh with nothing new keeps the cursor in the answer box', d.focusKept === true && d.draft === 'half typed', { focus: d.focusKept, draft: d.draft });
  t('decisions page: "Answered or acted on" stays open over a refresh', d.doneStaysOpen === true, d.doneStaysOpen);
  t('decisions page: the section folds after the last answer', d.openAtEnd === false && /\(0\)/.test(d.countEnd), { open: d.openAtEnd, count: d.countEnd });

  fs.appendFileSync(data.decisionFile, JSON.stringify({ id: 'walk-4', state: 'read', by: 'Report job', at: new Date().toISOString() }) + '\n');
  h.providers.get('chatRibbon.decisions').refresh();
  const rd = runPage(page(dec, { m: dec.last('data') }, `async () => { send(V.m); await wait(100); return { text: $$('details.done .deliv').map(x => x.textContent) }; }`), 600, 700);
  t('decisions page: the read signal is shown in words', (rd.text || []).some(x => /Read by Report job/.test(x)), rd);

  // ---- the waiting view ----
  const wv = h.open('chatRibbon.waiting', { ready: false });
  wv.posted.length = 0; wv.receive({ type: 'ready' });
  const wdata = wv.last('data') || { type: 'data', rows: [] };
  const w = runPage(page(wv, { m: wdata }, `async () => {
    send(V.m); await wait(50);
    const rows = $$('button.row');
    if (rows[0]) rows[0].click();
    return { n: rows.length, text: rows.map(r => r.textContent), posted: window.__posted };
  }`), 600, 600);
  t('waiting page: two rows; a click posts the open request for that chat', w.n === 2 && w.posted.some(m => m.type === 'open' && wdata.rows[0] && m.id === wdata.rows[0].id), w);

  h.dispose();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* held */ }
  console.log(`\nwiring (page): ${passed} passed, ${failed.length} failed`);
  if (failed.length) console.log('RED: ' + failed.join(' | '));
  process.exit(failed.length ? 1 : 0);
})();
