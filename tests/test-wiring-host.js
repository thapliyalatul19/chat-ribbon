// Wiring tests, host side: the extension's real activate() runs against tests/fake-vscode.js on an invented chat history
// (tests/synthetic.js). Every contributed command and view is fired and its visible effect asserted: what was posted to
// the page, what was written to the decision file, what was asked of VS Code.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const pkg = require('../package.json');
const synthetic = require('./synthetic');
const fake = require('./fake-vscode');

let passed = 0; const failed = [];
const ok = (cond, what) => { if (!cond) throw new Error(what); };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function setup(opts = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-wire-'));
  const workspace = path.join(tmp, 'ws'); fs.mkdirSync(workspace);
  const data = synthetic.build({ root: path.join(tmp, 'projects'), workspace });
  const h = fake.start({ workspace, installed: opts.installed, chatTab: opts.chatTab, chatLabel: synthetic.TITLE, settings: { 'chatRibbon.projectsDir': data.root, 'chatRibbon.decisionFile': data.decisionFile, ...(opts.settings || {}) } });
  return { h, data, tmp };
}
const lines = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
const idle = h => h.providers.get('chatRibbon.promptRail').nav.idle();
const jumped = (h, text) => h.log.clipboard.includes(text) && h.log.commands.some(c => c.id === 'editor.action.webvieweditor.findNext');
const reset = h => { h.log.clipboard.length = 0; h.log.commands.length = 0; h.log.status.length = 0; };

async function t(name, fn, opts) {
  let s = null;
  try { s = setup(opts); await fn(s); passed++; console.log('ok   ' + name); }
  catch (e) { failed.push(name); console.log('FAIL ' + name + '\n       ' + (e && e.message || e)); }
  finally { if (s) { await sleep(0); s.h.dispose(); try { fs.rmSync(s.tmp, { recursive: true, force: true }); } catch { /* a watcher may still hold it */ } } }
}

// The ribbon open on the long chat, with one prompt after the /clear already selected (index 30).
function ribbon(s, at = 30) {
  const v = s.h.open('chatRibbon.promptRail');
  const d = v.last('data');
  ok(d && d.data.prompts.length === 47, 'the long chat has 47 rows, got ' + (d && d.data.prompts.length));
  if (at != null) v.receive({ type: 'navSelect', index: at });
  reset(s.h); v.posted.length = 0;
  return { v, prompts: d.data.prompts };
}

async function navCase(s, command, want) {
  const { v, prompts } = ribbon(s);
  await s.h.run(command); await idle(s.h);
  const sel = v.last('select');
  ok(sel && sel.index === want, `${command}: the rail selection did not move to index ${want} (got ${sel ? sel.index : 'no select message'}; status: ${s.h.log.status.join(' / ')})`);
  ok(jumped(s.h, prompts[want].text), `${command}: no jump was requested for "${prompts[want].text}"`);
}

(async () => {
  await t('every contributed command and keybinding command is registered', ({ h }) => {
    const ids = pkg.contributes.commands.map(c => c.command).concat(pkg.contributes.keybindings.map(k => k.command));
    for (const id of ids) ok(h.commands.has(id), 'not registered: ' + id);
  });
  await t('every contributed view has a provider; the decisions context key is set', ({ h }) => {
    for (const list of Object.values(pkg.contributes.views)) for (const v of list) ok(h.providers.has(v.id), 'no provider: ' + v.id);
    eq(h.log.contexts['chatRibbon.hasDecisionFile'], true, 'context key');
  });

  await t('command nextPrompt moves the selection and jumps', s => navCase(s, 'chatRibbon.nextPrompt', 31));
  await t('command previousPrompt moves the selection and jumps', s => navCase(s, 'chatRibbon.previousPrompt', 29));
  await t('command lastPrompt moves the selection and jumps', s => navCase(s, 'chatRibbon.lastPrompt', 46));
  await t('command firstPrompt moves the selection and says the chat cannot show it (before /clear)', async s => {
    const { v } = ribbon(s);
    await s.h.run('chatRibbon.firstPrompt'); await idle(s.h);
    ok(v.last('select') && v.last('select').index === 0, 'selection did not move to 0');
    ok(s.h.log.status.some(m => /before \/clear/.test(m)), 'no before-/clear message: ' + s.h.log.status);
  });
  await t('command goToPrompt asks for a number, moves and jumps', async s => {
    s.h.answers.inputBox = '35';
    await navCase(s, 'chatRibbon.goToPrompt', 34);
    ok(s.h.log.inputBox.length === 0 || /1 to 47/.test(s.h.log.inputBox[0].prompt), 'box prompt');
  });
  await t('command goToPrompt with a number that does not exist says so and moves nothing', async s => {
    const { v } = ribbon(s);
    s.h.answers.inputBox = '999';
    await s.h.run('chatRibbon.goToPrompt'); await idle(s.h);
    ok(s.h.log.inputBox.length === 1, 'no input box');
    ok(/whole number from 1 to 47/.test(s.h.log.inputBox[0].validateInput('999') || ''), 'the box does not reject 999');
    ok(s.h.log.status.some(m => /no prompt 999/.test(m)), 'status: ' + s.h.log.status);
    ok(!v.last('select'), 'selection moved');
  });
  await t('keyboard command works before the ribbon view was ever opened', async s => {
    await s.h.run('chatRibbon.lastPrompt'); await idle(s.h);
    ok(jumped(s.h, 'Prompt 46: last check of everything'), 'no jump; status: ' + s.h.log.status.join(' / '));
  });

  // Claude Code names a project folder by turning every character that is not a letter or digit into "-".
  await t('a workspace path with a space, a dot and an underscore finds its own chats', ({ h, tmp, data }) => {
    h.dispose();
    const workspace = path.join(tmp, 'My Work', 'app_v2.1'); fs.mkdirSync(workspace, { recursive: true });
    const own = path.join(data.root, workspace.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(own);
    const f = path.join(own, 'eeeeeeee-0000-4000-8000-000000000001.jsonl');
    fs.writeFileSync(f, JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - 86400000).toISOString(), message: { role: 'user', content: 'mine' } }) + '\n');
    fs.utimesSync(f, new Date(Date.now() - 86400000), new Date(Date.now() - 86400000));   // older than every other chat
    const h2 = fake.start({ workspace, settings: { 'chatRibbon.projectsDir': data.root } });
    try {
      const d = h2.open('chatRibbon.promptRail').last('data');
      ok(d.file === f, 'the ribbon shows another workspace\'s chat: ' + path.basename(path.dirname(d.file)));
    } finally { h2.dispose(); }
  });

  await t('keys pressed inside the ribbon (navKey message) move the selection and jump', async s => {
    const { v, prompts } = ribbon(s);
    for (const [op, want] of [['next', 31], ['prev', 30], ['last', 46]]) {
      v.receive({ type: 'navKey', op }); await idle(s.h);
      ok(v.last('select') && v.last('select').index === want, op + ': selection did not move to ' + want);
    }
    ok(jumped(s.h, prompts[46].text), 'no jump');
    s.h.answers.inputBox = '35';
    v.receive({ type: 'navKey', op: 'goto' }); await idle(s.h);
    ok(v.last('select').index === 34, 'goto');
  });

  await t('command refresh posts the transcript again with what was added', async s => {
    const { v } = ribbon(s, null);
    fs.appendFileSync(s.data.files.part2, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: 'Prompt 47: one more' } }) + '\n');
    s.h.run('chatRibbon.refresh');
    const d = v.last('data');
    ok(d && d.data.prompts.length === 48, 'rows after refresh: ' + (d && d.data.prompts.length));
  });
  await t('command pickSession pins the chosen chat; "newest" follows again', async s => {
    const { v } = ribbon(s, null);
    s.h.answers.quickPick = items => items.find(i => i.file === s.data.files.part1);
    await s.h.run('chatRibbon.pickSession');
    let d = v.last('data');
    ok(d && d.file === s.data.files.part1 && d.pinned === true && d.data.prompts.length === 20, 'not pinned to part 1');
    s.h.answers.quickPick = items => items[0];
    await s.h.run('chatRibbon.pickSession');
    d = v.last('data');
    ok(d.file === s.data.files.part2 && d.pinned === false, 'did not go back to the newest');
  });
  await t('the session list in the ribbon (pick message) switches the chat', s => {
    const { v } = ribbon(s, null);
    v.receive({ type: 'ready' });
    v.receive({ type: 'pick', sid: v.last('data').sessions.find(x => x.file === s.data.files.part1).sid });
    ok(v.last('data').file === s.data.files.part1, 'not switched');
  });
  await t('focusing a Claude chat tab by title makes the ribbon follow it', s => {
    const other = path.join(s.data.dir, 'aaaaaaaa-0000-4000-8000-000000000009.jsonl');
    fs.writeFileSync(other, [{ type: 'custom-title', customTitle: 'Other chat' }, { type: 'user', timestamp: new Date(Date.now() - 86400000).toISOString(), message: { role: 'user', content: 'hello other' } }].map(JSON.stringify).join('\n') + '\n');
    fs.utimesSync(other, new Date(Date.now() - 86400000), new Date(Date.now() - 86400000));
    const { v } = ribbon(s, null);
    s.h.focusTab('Other chat');
    ok(v.last('data') && v.last('data').file === other, 'did not follow the tab');
  });
  await t('"Jump to in chat" and "Copy" buttons reach VS Code', async s => {
    const { v, prompts } = ribbon(s, null);
    await v.receive({ type: 'jump', i: 40, text: prompts[40].text });
    ok(jumped(s.h, prompts[40].text), 'no jump');
    await v.receive({ type: 'copy', i: 40, what: 'prompt' });
    eq(s.h.clipboardNow(), prompts[40].text, 'clipboard');
  });
  // A side-bar chat has no find box: a paste there would land in the message box. Nothing may be pasted.
  const pasted = h => h.log.commands.some(c => /clipboardPasteAction|showFind|claude-vscode\.focus/.test(c.id));
  await t('no chat in an editor tab: the five commands move the ribbon, paste nothing, leave the clipboard alone and say why', async s => {
    const { v } = ribbon(s);
    await s.h.run('chatRibbon.nextPrompt'); await idle(s.h);
    eq(v.last('select').index, 31, 'selection');
    ok(!pasted(s.h), 'pasted into whatever had focus: ' + s.h.log.commands.map(c => c.id).join(' '));
    eq(s.h.log.clipboard, [], 'clipboard written');
    ok(s.h.log.status.some(x => /open the chat in an editor tab to scroll it/.test(x)), 'no message: ' + s.h.log.status.join(' / '));
  }, { chatTab: false });
  await t('no chat in an editor tab: the "Jump to in chat" button pastes nothing and says why', async s => {
    const { v, prompts } = ribbon(s, null);
    await v.receive({ type: 'jump', i: 40, text: prompts[40].text });
    ok(!pasted(s.h) && s.h.log.clipboard.length === 0, 'pasted or wrote the clipboard');
    ok(s.h.log.status.some(x => /open the chat in an editor tab to scroll it/.test(x)), 'no message');
  }, { chatTab: false });
  await t('the chat tab in the second column is focused before its find box opens', async s => {
    const { v, prompts } = ribbon(s, null);
    const g = s.h.vscode.window.tabGroups;
    const chat = { viewColumn: 2, activeTab: g.activeTabGroup.activeTab };
    g.activeTabGroup.activeTab = { label: 'a.js', input: {} };
    g.all = [g.activeTabGroup, chat];
    s.h.commands.set('workbench.action.focusSecondEditorGroup', () => { g.activeTabGroup = chat; });   // VS Code moves the focus to that group
    await v.receive({ type: 'jump', i: 40, text: prompts[40].text });
    const ids = s.h.log.commands.map(c => c.id);
    ok(ids.indexOf('workbench.action.focusSecondEditorGroup') >= 0 && ids.indexOf('workbench.action.focusSecondEditorGroup') < ids.indexOf('editor.action.webvieweditor.showFind'), ids.join(' '));
    // the first search after the box opens does not scroll the chat: a second findNext and one step back
    eq(ids.filter(x => /webvieweditor\.find/.test(x)).map(x => x.split('.').pop()), ['findNext', 'findNext', 'findPrevious'], 'find steps');
  });
  await t('every posted turn carries details: tools, files, how it ended', s => {
    const { prompts } = ribbon(s, null);
    const edit = prompts.find(p => p.details && p.details.files.length);
    ok(edit && edit.details.tools.some(x => x[0] === 'Edit') && edit.details.files.some(f => f.path.startsWith('src/')), 'no edit details');
    eq(prompts.find(p => p.text.startsWith('Prompt 41')).details.end, 'interrupted', 'interrupted turn');
    eq(prompts.find(p => p.text.startsWith('Prompt 42')).details.end, 'error', 'error turn');
    eq(prompts.find(p => p.text.startsWith('Prompt 44')).details.end, 'question', 'question turn');
  });
  await t('the ribbon bar lists the open decisions and an answer there is written', s => {
    const { v } = ribbon(s, null);
    s.h.providers.get('chatRibbon.promptRail').applyDecisions(true);
    eq(v.last('data').ledger.waiting.map(w => w.id), ['walk-1', 'walk-2', 'walk-3'], 'bar');
    const before = lines(s.data.decisionFile).length;
    v.receive({ type: 'answerDecision', id: 'walk-2', text: 'Blue' });
    eq(lines(s.data.decisionFile).length, before + 1, 'lines');
    ok(v.last('result') && v.last('result').saved, 'no saved result');
    eq(v.last('data').ledger.waiting.map(w => w.id), ['walk-1', 'walk-3'], 'bar after');
  });

  await t('decisions view shows three open and one answered', ({ h }) => {
    const v = h.open('chatRibbon.decisions');
    const d = v.last('data');
    eq(d.open.map(x => x.id), ['walk-1', 'walk-2', 'walk-3'], 'open');
    eq(d.done.map(x => x.id), ['walk-4'], 'done');
    eq(v.badge && v.badge.value, 3, 'badge');
  });
  await t('answering in the decisions view writes the file; after the last one the list is empty', ({ h, data }) => {
    const rail = h.open('chatRibbon.promptRail');
    const v = h.open('chatRibbon.decisions');
    const before = lines(data.decisionFile).length;
    for (const [id, text] of [['walk-1', 'publish'], ['walk-2', 'my own words'], ['walk-3', 'no']]) {
      v.receive({ type: 'answer', id, text });
      ok(v.last('result').saved, 'not saved ' + id);
    }
    eq(lines(data.decisionFile).length, before + 3, 'lines');
    eq(v.last('data').open, [], 'open after');
    eq(v.badge, undefined, 'badge cleared');
    eq(rail.last('data').ledger.waiting, [], 'ribbon bar empty');
  });
  await t('a "read" line shows the answer as read; without it a late answer says not read', async ({ h, data }) => {
    const v = h.open('chatRibbon.decisions');
    eq(v.last('data').done[0].delivery.read, false, 'unread first');
    fs.appendFileSync(data.decisionFile, JSON.stringify({ id: 'walk-4', state: 'read', by: 'Report job', at: new Date().toISOString() }) + '\n');
    await sleep(900);   // the file watcher, not a manual refresh
    const d = v.last('data').done[0].delivery;
    ok(d.read && d.readBy === 'Report job', 'not shown as read: ' + JSON.stringify(d));
  });
  await t('a new question brings the open decisions view into sight without focus', async ({ h, data }) => {
    const v = h.open('chatRibbon.decisions');
    fs.appendFileSync(data.decisionFile, JSON.stringify({ id: 'walk-5', state: 'open', question: 'A new one?', asked_at: new Date().toISOString() }) + '\n');
    h.providers.get('chatRibbon.decisions').refresh();
    await sleep(20);   // the view's context key is set first, then it is shown
    eq(v.shown, [true], 'view.show(true)');
  });
  await t('a new question with the view never opened asks VS Code to show it and keeps focus', async ({ h, data }) => {
    await sleep(5200);   // the first look of the 5 s timer
    fs.appendFileSync(data.decisionFile, JSON.stringify({ id: 'walk-6', state: 'open', question: 'Another new one?', asked_at: new Date().toISOString() }) + '\n');
    await sleep(5200);
    const c = h.log.commands.find(x => x.id === 'chatRibbon.decisions.focus');
    ok(c, 'view focus command not run');
    ok(c.args[0] && c.args[0].preserveFocus === true, 'it takes keyboard focus (no preserveFocus argument)');
  });
  await t('changing the decision-file setting updates the context key and the view', ({ h }) => {
    const v = h.open('chatRibbon.decisions');
    h.set('chatRibbon.decisionFile', '');
    eq(h.log.contexts['chatRibbon.hasDecisionFile'], false, 'context');
    eq(v.last('data').open, [], 'view emptied');
  });

  await t('waiting view lists the two waiting chats when the page says ready', ({ h }) => {
    const v = h.open('chatRibbon.waiting', { ready: false });
    v.posted.length = 0;          // anything posted before the page loaded is lost in VS Code
    v.receive({ type: 'ready' });
    const d = v.last('data');
    ok(d, 'nothing was sent to the page after it said ready');
    eq(d.rows.map(r => r.project), ['walk-docs', 'walk-api'], 'rows');
    eq(v.badge && v.badge.value, 2, 'badge');
  });
  await t('waiting view lists the chats when the alert setting started the scan first', ({ h }) => {
    const v = h.open('chatRibbon.waiting', { ready: false });
    v.posted.length = 0;
    v.receive({ type: 'ready' });
    ok(v.last('data') && v.last('data').rows.length === 2, 'page stays empty');
  }, { settings: { 'chatRibbon.waitingAlert': true } });
  await t('a chat that stops waiting leaves the list, also when the view was hidden', ({ h, data }) => {
    const v = h.open('chatRibbon.waiting');
    v.setVisible(false);
    fs.appendFileSync(data.files.waitingC, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: 'yes add it' } }) + '\n');
    h.providers.get('chatRibbon.waiting').refresh(true);      // the 10 s timer, while hidden
    v.posted.length = 0;
    v.setVisible(true);
    const d = v.last('data');
    ok(d, 'nothing was sent when the view came back');
    eq(d.rows.map(r => r.project), ['walk-api'], 'rows');
  });
  // The scan runs from activate on (a hidden view never opens), and every tick reads the chats, also when something else read them 2 s before.
  await t('the waiting list is read again on every 10 s tick, also soon after another read', ({ h, data }) => {
    const w = h.providers.get('chatRibbon.waiting');
    ok(w.timer, 'no 10 s timer before the view was opened');
    const v = h.open('chatRibbon.waiting');
    fs.appendFileSync(data.files.waitingC, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: 'yes' } }) + '\n');
    w.scanner.lastAt = Date.now() - 2000;
    w.refresh(true);   // what the timer runs
    eq(v.last('data').rows.map(r => r.project), ['walk-api'], 'rows');
  });
  await t('clicking a waiting chat without Claude Code copies the resume command and says so', async ({ h }) => {
    const v = h.open('chatRibbon.waiting');
    const rows = h.providers.get('chatRibbon.waiting').rows;
    await v.receive({ type: 'open', id: rows[0].id });
    ok(h.clipboardNow().includes('claude --resume ' + rows[0].id), 'clipboard: ' + h.clipboardNow());
    ok(v.last('note') && /copied/.test(v.last('note').text), 'no note');
  });
  await t('clicking a waiting chat with Claude Code asks it to open that chat', async ({ h }) => {
    const v = h.open('chatRibbon.waiting');
    const rows = h.providers.get('chatRibbon.waiting').rows;
    // Claude Code opens only chats of the folder this window has open: make the chat's project folder the open one.
    h.vscode.workspace.workspaceFolders = [{ uri: { fsPath: path.basename(path.dirname(rows[1].file)) } }];
    await v.receive({ type: 'open', id: rows[1].id });
    eq(h.log.external, ['vscode://anthropic.claude-code/open?session=' + rows[1].id], 'address');
  }, { installed: ['anthropic.claude-code'] });
  await t('clicking a waiting chat of another folder does not open an empty chat: the resume command is copied and the folder named', async ({ h }) => {
    const v = h.open('chatRibbon.waiting');
    const rows = h.providers.get('chatRibbon.waiting').rows;
    await v.receive({ type: 'open', id: rows[1].id });
    eq(h.log.external, [], 'asked Claude Code to open a chat it cannot open here');
    ok(h.clipboardNow().includes('claude --resume ' + rows[1].id), 'clipboard: ' + h.clipboardNow());
    ok(v.last('note') && /another folder/.test(v.last('note').text) && v.last('note').text.includes(rows[1].project), 'note: ' + (v.last('note') || {}).text);
  }, { installed: ['anthropic.claude-code'] });
  await t('with the alert on, a chat that starts waiting raises one notification', ({ h, data }) => {
    h.open('chatRibbon.waiting');
    const dir = path.join(data.root, 'walk-new'); fs.mkdirSync(dir);
    const ts = new Date(Date.now() - 60000);
    const f = path.join(dir, 'dddddddd-0000-4000-8000-000000000001.jsonl');
    fs.writeFileSync(f, [{ type: 'user', timestamp: ts.toISOString(), message: { role: 'user', content: 'x' } }, { type: 'assistant', timestamp: ts.toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'Shall I go on?' }] } }].map(JSON.stringify).join('\n') + '\n');
    fs.utimesSync(f, ts, ts);
    h.providers.get('chatRibbon.waiting').refresh(true);
    eq(h.log.info.length, 1, 'notifications');
  }, { settings: { 'chatRibbon.waitingAlert': true } });

  console.log(`\nwiring (host): ${passed} passed, ${failed.length} failed`);
  if (failed.length) console.log('RED: ' + failed.join(' | '));
  process.exit(failed.length ? 1 : 0);
})();
