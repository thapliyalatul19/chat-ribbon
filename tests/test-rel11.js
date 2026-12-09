// REL11: the adversarial checks of the independent review (file boundaries, message authorization, resume command, jump focus
// safety, size bounds) plus the repair items found in the same review and in the hand walk. Every case was run RED on
// commit c63101f before its fix. Fixtures use invented names under the temp folder only.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const rail = require('../lib/rail');
const waiting = require('../lib/waiting');
const decisionfile = require('../lib/decisionfile');
const cfg = require('../lib/config');
const actions = require('../lib/actions');
const fake = require('./fake-vscode');
const { findBrowser, runPage } = require('./browser');
const { railPage } = require('./pagebuilder');

let passed = 0, failed = 0, skipped = 0;
const ok = (what, cond, got) => { if (cond) { passed++; console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (got !== undefined ? '\n       got ' + JSON.stringify(got).slice(0, 300) : '')); } };
async function t(what, fn) { try { await fn(); } catch (e) { failed++; console.log('FAIL ' + what + '\n       threw ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-rel11-'));
let n = 0;
const MIN = 60000, MiB = 1048576;
const iso = ms => new Date(ms).toISOString();
const U = (ms, text, extra) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: text }, ...(extra || {}) });
const A = (ms, content) => ({ type: 'assistant', timestamp: iso(ms), message: { role: 'assistant', content: typeof content === 'string' ? [{ type: 'text', text: content }] : content } });
const write = (f, recs) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, recs.map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + '\n'); };
const UUID = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');

// One projects folder with the open workspace's chats.
function world(chats) {
  const base = path.join(tmp, 'w' + (++n));
  const workspace = path.join(base, 'ws'), projects = path.join(base, 'projects'), outside = path.join(base, 'outside');
  fs.mkdirSync(workspace, { recursive: true }); fs.mkdirSync(outside, { recursive: true });
  const dir = path.join(projects, rail.projectDirName(workspace));
  fs.mkdirSync(dir, { recursive: true });
  const files = {};
  for (const c of chats) {
    const at = Date.now() - (c.ageMin || 0) * MIN;
    const f = path.join(dir, (c.id || c.name) + '.jsonl');
    write(f, (c.title ? [{ type: 'custom-title', customTitle: c.title }] : []).concat(c.records || [U(at - 2000, 'invented prompt ' + c.name), A(at - 1000, 'Done.')]));
    fs.utimesSync(f, new Date(at), new Date(at));
    files[c.name] = f;
  }
  return { base, workspace, projects, outside, dir, files };
}
const start = (w, extra = {}) => fake.start({ workspace: w.workspace, installed: extra.installed, chatTab: extra.chatTab, chatLabel: extra.chatLabel, settings: { 'chatRibbon.projectsDir': w.projects, ...(extra.settings || {}) } });
const openRibbon = h => { const v = h.open('chatRibbon.promptRail'); return { v, last: () => v.last('data') }; };
const sidOf = (m, file) => { const s = (m.sessions || []).find(x => x.file === file); return s && s.sid; };

// Bytes read by the code under test.
function countReads(fn) {
  const o = { rs: fs.readSync, rf: fs.readFileSync, rfs: fs.readFile };
  let bytes = 0;
  fs.readSync = function (...a) { const r = o.rs.apply(this, a); bytes += r; return r; };
  fs.readFileSync = function (...a) { const r = o.rf.apply(this, a); bytes += r.length; return r; };
  try { return { value: fn(), bytes: () => bytes }; } finally { fs.readSync = o.rs; fs.readFileSync = o.rf; fs.readFile = o.rfs; }
}

(async () => {
  // ================= B1: filesystem containment =================
  await t('B1', async () => {
    const w = world([{ name: 'real', title: 'Real chat' }]);
    const canary = path.join(w.outside, 'canary.jsonl');
    write(canary, [U(Date.now() - 5 * MIN, 'OUTSIDE_CANARY prompt'), A(Date.now() - 4 * MIN, 'Shall I proceed with the canary?')]);
    // a directory junction inside the projects folder pointing outside (works without privilege on Windows)
    const link = path.join(w.projects, 'linked-project');
    fs.symlinkSync(w.outside, link, 'junction');
    const h = start({ ...w, workspace: path.join(w.base, 'another-folder') }, { settings: {} });
    const o = openRibbon(h);
    const listed = (o.last().sessions || []).map(s => s.file);
    ok('B1 junction: the linked transcript is not listed in the ribbon', !listed.some(f => /canary/.test(f)), listed);
    const sc = new waiting.Scanner({ root: w.projects, now: Date.now });
    ok('B1 junction: the linked transcript is not in the waiting scan', !sc.scan(true).some(r => /canary/.test(r.file)), sc.scan(true).map(r => r.id));
    let threw = false, got = null;
    try { got = rail.parseFile(path.join(link, 'canary.jsonl'), { root: w.projects }); } catch { threw = true; }
    ok('B1 junction: parseFile refuses a file reached through the link', threw && !got);
    let t2 = false;
    try { rail.sessionTitle(path.join(link, 'canary.jsonl'), w.projects); rail.firstPrompt(path.join(link, 'canary.jsonl'), 262144, w.projects); } catch { t2 = true; }
    ok('B1 junction: title and first-prompt readers return nothing for it', rail.sessionTitle(path.join(link, 'canary.jsonl'), w.projects) === null && rail.firstPrompt(path.join(link, 'canary.jsonl'), 262144, w.projects) === null && !t2);
    h.dispose();

    // a file symlink: needs a privilege this machine may lack; then the link is simulated by a stub of the path resolver
    const fileLink = path.join(w.dir, 'filelink.jsonl');
    let real = true;
    try { fs.symlinkSync(canary, fileLink, 'file'); } catch { real = false; }
    if (!real) { skipped++; console.log('SKIPPED real file symlink (no privilege to create one here); the stub case below stands in for it'); write(fileLink, [U(Date.now() - 3 * MIN, 'stub link body')]); }
    const rp = fs.realpathSync, lst = fs.lstatSync;
    if (!real) {
      fs.realpathSync = Object.assign((p, ...a) => (path.resolve(String(p)) === path.resolve(fileLink) ? canary : rp(p, ...a)), { native: rp.native });
      fs.lstatSync = (p, ...a) => { const s = lst(p, ...a); return path.resolve(String(p)) === path.resolve(fileLink) ? Object.create(s, { isSymbolicLink: { value: () => true }, isFile: { value: () => false } }) : s; };
    }
    try {
      const ls = rail.listSessions([w.dir], 40, w.projects);
      ok('B1 file link: not listed', !ls.some(s => s.file === fileLink), ls.map(s => path.basename(s.file)));
      let th = false; try { rail.parseFile(fileLink, { root: w.projects }); } catch { th = true; }
      ok('B1 file link: not read', th);
    } finally { fs.realpathSync = rp; fs.lstatSync = lst; }

    // a directory whose name ends in .jsonl is not a transcript
    fs.mkdirSync(path.join(w.dir, 'folder.jsonl'));
    let boom = null, ls2 = [];
    try { ls2 = rail.listSessions([w.dir], 40, w.projects); } catch (e) { boom = e; }
    ok('B1 a folder named x.jsonl is skipped without error', !boom && !ls2.some(s => /folder/.test(s.file)), String(boom));
  });

  // ================= B2: webview messages are authorized =================
  await t('B2', async () => {
    const w = world([{ name: 'a', title: 'Alpha', ageMin: 10 }, { name: 'b', title: 'Beta', ageMin: 20 }]);
    const evil = path.join(w.outside, 'evil.jsonl');
    write(evil, [U(Date.now() - 3 * MIN, 'OUTSIDE_CANARY'), A(Date.now() - 2 * MIN, 'ok.')]);
    const h = start(w);
    const o = openRibbon(h);
    o.v.receive({ type: 'pick', file: evil });
    ok('B2 a pick message that names a file is not obeyed', o.last().file !== evil && !JSON.stringify(o.last().data).includes('OUTSIDE_CANARY'), o.last().file);
    o.v.receive({ type: 'pick', sid: 'not-a-known-id' });
    ok('B2 an unknown session id is ignored', o.last().pinned === false);
    const sid = sidOf(o.last(), w.files.b);
    ok('B2 the host gave every listed chat an opaque id', !!sid && !/[\\/]/.test(sid) && !sid.includes('Beta'), sid);
    o.v.receive({ type: 'pick', sid });
    ok('B2 a known id selects that chat', o.last().file === w.files.b && o.last().pinned === true, o.last().file);
    // malformed messages do nothing and do not throw
    const before = o.v.posted.length;
    for (const m of [null, 5, 'x', { type: 42 }, { type: 'navSelect', index: 'x' }, { type: 'navSelect', index: -3 }, { type: 'navSelect', index: 99999999 }, { type: 'navKey', op: '__proto__' },
      { type: 'answerDecision', id: { toString: 1 }, text: 'a' }, { type: 'copy', text: 'raw page text' }, { type: 'jump', text: 'raw page text' }, { type: 'jump', i: 'a' }, { type: 'nonsense' }]) {
      try { await o.v.receive(m); } catch (e) { ok('B2 a malformed message does not throw: ' + JSON.stringify(m), false, String(e)); }
    }
    ok('B2 text typed by the page is never copied or pasted', !h.log.clipboard.includes('raw page text'), h.log.clipboard);
    ok('B2 the selected row is not moved by an out-of-range index', (o.v.last('select') || { index: 0 }).index < 1000);
    // the folder setting changes: a pick of the old folder does not survive
    const w2 = world([{ name: 'z', title: 'Zed' }]);
    h.set('chatRibbon.projectsDir', w2.projects);
    await sleep(50);
    ok('B2 changing the projects folder clears the picked chat', o.last().pinned === false && o.last().file !== w.files.b, o.last().file);
    h.dispose();
  });

  // ================= B3: resume command =================
  await t('B3', async () => {
    const good = UUID(7);
    ok('B3 a normal session id gives only the claude command', waiting.resumeCommand({ id: good, cwd: 'C:\\proj one' }) === 'claude --resume ' + good, waiting.resumeCommand({ id: good, cwd: 'C:\\proj one' }));
    for (const id of ['$(calc)', 'a;b', 'x && del *', 'a b', '`id`', '..\\..\\x', "x'y", 'x|y', 'x\ny', '']) {
      const c = waiting.resumeCommand({ id, cwd: '' });
      ok('B3 hostile id gives no command: ' + JSON.stringify(id), c === null, c);
    }
    for (const cwd of ['x" & calc & "', '$(whoami)', '/a;b', 'C:\\a"; rm -rf ~; "', '`x`']) {
      const c = waiting.resumeCommand({ id: good, cwd });
      ok('B3 hostile folder text never reaches the command: ' + JSON.stringify(cwd), c === 'claude --resume ' + good, c);
    }
    // host: a chat file with a hostile name, Claude Code not installed
    const w = world([{ name: 'bad', id: 'x;touch-pwned', records: [U(Date.now() - 40 * MIN, 'q'), A(Date.now() - 39 * MIN, 'Shall I go on?')] }]);
    const h = start(w, { settings: { 'chatRibbon.waitingAlert': true } });
    const v = h.open('chatRibbon.waiting');
    const rows = v.last('data').rows;
    ok('B3 the waiting list still shows the chat', rows.length === 1, rows);
    await v.receive({ type: 'open', id: rows[0].id });
    ok('B3 nothing hostile is copied to the clipboard', !h.log.clipboard.some(c => /[;&|$`]/.test(c)), h.log.clipboard);
    ok('B3 the page is told why', /cannot|not safe|copy/i.test((v.last('note') || {}).text || ''), v.last('note'));
    h.dispose();
  });

  // ================= B4: the jump follows the chat it targeted =================
  await t('B4', async () => {
    const mk = () => { const h = fake.start({ chatTab: true }); const g = h.vscode.window.tabGroups; g.activeTabGroup.activeTab = { label: 'Chat X', input: new h.vscode.TabInputWebview('mainThreadWebview-claudeVSCodePanel') }; return h; };
    const pasted = h => h.log.commands.some(c => c.id === 'editor.action.clipboardPasteAction');
    let h = mk();
    h.commands.set('editor.action.webvieweditor.showFind', async () => { h.focusTab('Other file', 'some.other.webview'); });
    let r = await actions.jump(h.vscode, 'needle one', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 the active tab changes after the find box opens: nothing is pasted', !pasted(h) && r.ok === false, { pasted: pasted(h), r });
    ok('B4 and the clipboard is put back', h.clipboardNow() === 'what was on the clipboard', h.clipboardNow());
    h.dispose();

    h = mk();
    h.commands.set('editor.action.webvieweditor.findNext', async () => { await h.vscode.env.clipboard.writeText('the user copied this meanwhile'); });
    await actions.jump(h.vscode, 'needle two', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 something the user copied meanwhile is not overwritten', h.clipboardNow() === 'the user copied this meanwhile', h.clipboardNow());
    h.dispose();

    h = mk();
    const order = [];
    for (const id of ['editor.action.webvieweditor.showFind', 'editor.action.webvieweditor.findPrevious']) h.commands.set(id, async () => { order.push(id.split('.').pop()); await sleep(30); });
    await Promise.all([actions.jump(h.vscode, 'first needle', () => {}, { expectLabel: 'Chat X', allowPaste: true }), actions.jump(h.vscode, 'second needle', () => {}, { expectLabel: 'Chat X', allowPaste: true }), actions.jump(h.vscode, 'third needle', () => {}, { expectLabel: 'Chat X', allowPaste: true })]);
    const ok1 = order.every((x, i) => x === (i % 2 === 0 ? 'showFind' : 'findPrevious'));
    ok('B4 overlapping jumps run one at a time', ok1 && order.length >= 2 && order.length <= 6, order);
    ok('B4 and the clipboard ends as the user had it', h.clipboardNow() === 'what was on the clipboard', h.clipboardNow());
    h.dispose();

    h = mk();
    r = await actions.jump(h.vscode, 'needle three', () => {}, { expectLabel: 'Some other chat title', allowPaste: true });
    ok('B4 a ribbon chat that is not the chat tab in front: nothing pasted', !pasted(h) && r.ok === false, r);
    h.dispose();
    h = mk();
    r = await actions.jump(h.vscode, 'needle four', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 the matching chat tab still works', pasted(h) && r.ok === true, r);
    h.dispose();
  });

  // ================= B5: size bounds =================
  await t('B5', async () => {
    const w = world([{ name: 'big', title: 'Big chat' }]);
    const big = path.join(w.dir, 'big.jsonl');
    const lines = [{ type: 'custom-title', customTitle: 'Big chat' }];
    const filler = 'x'.repeat(3900);
    let bytes = 0, k = 0;
    const out = [];
    while (bytes < 40 * MiB) {
      const r1 = JSON.stringify(U(Date.now() - 900 * MIN + k * 1000, 'prompt number ' + k)), r2 = JSON.stringify(A(Date.now() - 900 * MIN + k * 1000 + 500, 'answer ' + k + ' ' + filler));
      out.push(r1, r2); bytes += r1.length + r2.length + 2; k++;
    }
    fs.writeFileSync(big, JSON.stringify(lines[0]) + '\n' + out.join('\n') + '\n');
    const size = fs.statSync(big).size;
    ok('B5 fixture is over 40 MiB', size > 40 * MiB, size);
    let t0 = Date.now();
    const r = countReads(() => rail.parseFile(big, { root: w.projects }));
    ok('B5 a huge transcript is read at most 26 MiB per parse', r.bytes() <= 26 * MiB, r.bytes());
    const pf = r.value;
    ok('B5 the result says it is the last part', !!pf.truncated && pf.truncated.size === size && pf.truncated.read <= 26 * MiB, pf.truncated);
    ok('B5 the newest prompt is there', pf.prompts.length > 100 && pf.prompts[pf.prompts.length - 1].text === 'prompt number ' + (k - 1), pf.prompts.length);
    ok('B5 the parse is fast (under 6 s)', Date.now() - t0 < 6000, Date.now() - t0);
    // ids stay the same when a file over the cap grows
    const tids = pf.prompts.slice(-5).map(p => p.tid);
    fs.appendFileSync(big, JSON.stringify(U(Date.now(), 'one more prompt')) + '\n' + JSON.stringify(A(Date.now(), 'reply')) + '\n');
    const pf2 = rail.parseFile(big, { root: w.projects });
    ok('B5 the turn ids of a huge growing chat do not change', JSON.stringify(pf2.prompts.slice(-6, -1).map(p => p.tid)) === JSON.stringify(tids), { was: tids, now: pf2.prompts.slice(-6, -1).map(p => p.tid) });
    // title reads, listing and the scanner are bounded too
    const tr = countReads(() => rail.sessionTitle(big, w.projects));
    ok('B5 reading a title costs at most 4 MiB', tr.bytes() <= 4 * MiB && tr.value === 'Big chat', { bytes: tr.bytes(), title: tr.value });
    const fp = countReads(() => rail.firstPrompt(big, 262144, w.projects));
    ok('B5 the first prompt costs at most 1 MiB', fp.bytes() <= MiB, fp.bytes());
    const sc = new waiting.Scanner({ root: w.projects, now: Date.now });
    const sr = countReads(() => sc.scan(true));
    ok('B5 one waiting scan of the huge file costs at most 6 MiB', sr.bytes() <= 6 * MiB, sr.bytes());
    // the page is told
    const h = start(w);
    const o = openRibbon(h);
    ok('B5 the host tells the page it shows the last part', !!(o.last().data && o.last().data.truncated), o.last().data && Object.keys(o.last().data));
    h.dispose();
    // decision file
    const df = path.join(w.base, 'dec.jsonl');
    const dl = [JSON.stringify({ id: 'old', state: 'open', question: 'old one?', asked_at: iso(Date.now() - 9 * 3600000) })];
    const pad = JSON.stringify({ id: 'pad', state: 'open', question: 'p' + 'y'.repeat(2000), asked_at: iso(Date.now()) });
    for (let i = 0; i < 6000; i++) dl.push(pad.replace('"pad"', '"pad' + i + '"'));
    dl.push(JSON.stringify({ id: 'newest', state: 'open', question: 'newest one?', asked_at: iso(Date.now()) }));
    fs.writeFileSync(df, dl.join('\n') + '\n');
    const dr = countReads(() => decisionfile.readFile(df));
    ok('B5 the decision file read is bounded to 9 MiB', dr.bytes() <= 9 * MiB && dr.value.records.some(r => r.id === 'newest') && dr.value.truncated, { bytes: dr.bytes(), t: dr.value.truncated });
  });

  // ================= S1, S2: records =================
  await t('S1/S2', async () => {
    const ts = i => iso(Date.parse('2026-01-01T00:00:00Z') + i * 1000);
    const lines = ['null', '5', '"s"', '[]',
      JSON.stringify({ type: 'user', timestamp: ts(1), message: { content: 'first real prompt' } }),
      JSON.stringify({ type: 'assistant', timestamp: ts(2), message: { content: [null, { type: 'tool_use', id: 'q9', name: 'AskUserQuestion', input: { questions: { question: 'not an array' } } }, { type: 'text', text: 'reply one' }] } }),
      JSON.stringify({ type: 'user', timestamp: ts(3), message: { content: [null, { type: 'tool_result', tool_use_id: 'q9', content: 'x' }] } }),
      JSON.stringify({ type: 'assistant', timestamp: ts(4), message: { content: [{ type: 'tool_use', id: 'q10', name: 'AskUserQuestion', input: { questions: [null, { question: 'ok?', options: [null, { label: 'A' }] }] } }] } }),
      JSON.stringify({ type: 'user', timestamp: ts(10), message: { content: 'second prompt' } })];
    let res = null, err = null;
    try { res = rail.parseLines(lines); } catch (e) { err = e; }
    ok('S1 odd JSON records do not stop the parse', !err && res && res.prompts.length === 2, String(err));
    ok('S1 the valid prompts around them are kept', res && res.prompts[0].text === 'first real prompt' && res.prompts[1].text === 'second prompt');
    let dp = null, derr = null;
    try { dp = decisionfile.parse([JSON.stringify({ id: { toString: 1 }, question: 'bad id?' }), JSON.stringify({ id: 'good', question: 'good one?' })].join('\n')); } catch (e) { derr = e; }
    ok('S1 a decision record with an unusable id is skipped, the rest kept', !derr && dp && dp.length === 1 && dp[0].id === 'good', String(derr));
    const g = rail.parseLines([JSON.stringify(U(Date.parse('2026-01-01T00:00:00Z'), 'go')), JSON.stringify(A(Date.parse('2026-01-01T00:00:10Z'), 'done')), JSON.stringify(U(Date.parse('2026-01-01T00:00:30Z'), 'go'))]);
    ok('S2 the same prompt sent twice within two minutes is two prompts', g.prompts.length === 2, g.prompts.length);
    const q = rail.parseLines([JSON.stringify({ type: 'attachment', timestamp: '2026-01-01T00:00:00Z', attachment: { type: 'queued_command', prompt: 'queued one', origin: { kind: 'human' } } }), JSON.stringify(U(Date.parse('2026-01-01T00:00:01Z'), 'queued one'))]);
    ok('S2 a queued command and the record it becomes are still one prompt', q.prompts.length === 1, q.prompts.length);
  });

  // ================= S4, S6, S7: host behaviour =================
  await t('S4/S6/S7/F3', async () => {
    const w = world([{ name: 'a', title: 'Alpha', ageMin: 5 }, { name: 'b', title: 'Beta', ageMin: 30 }]);
    const dfile = path.join(w.base, 'dec.jsonl');
    write(dfile, [{ id: 'q1', state: 'open', question: 'Old wording?', options: ['A', 'B'], asked_at: iso(Date.now() - 60000) }]);
    const h = start(w, { settings: { 'chatRibbon.decisionFile': dfile } });
    const o = openRibbon(h);
    const prov = h.providers.get('chatRibbon.promptRail');
    // S4
    fs.appendFileSync(dfile, JSON.stringify({ id: 'q1', question: 'New wording?', options: ['C', 'D'] }) + '\n');
    prov.applyDecisions();
    const led = o.last() && o.last().ledger;
    ok('S4 a changed question with the same id is shown again', led && led.waiting[0] && led.waiting[0].question === 'New wording?' && led.waiting[0].options.some(x => x.key === 'C') || (o.v.posted.filter(m => m.type === 'data').pop().ledger.waiting[0].question === 'New wording?'), o.v.posted.filter(m => m.type === 'data').pop().ledger);
    // S6
    const afterOpen = o.last().file;
    h.focusTab('Beta', 'some.other.extension.webview');
    ok('S6 another extension\'s page with a matching title does not move the ribbon', o.last().file === afterOpen, o.last().file);
    h.focusTab('Beta');
    ok('S6 a Claude Code chat tab with the same title does', o.last().file === w.files.b, o.last().file);
    // S7: a change the watcher missed is found by the quiet periodic refresh
    h.focusTab('Alpha');
    const f = w.files.a;
    const n0 = o.v.posted.filter(m => m.type === 'data').length;
    fs.appendFileSync(f, JSON.stringify(U(Date.now(), 'a prompt the watcher never announced')) + '\n');
    prov.refresh(true);
    const m1 = o.v.posted.filter(m => m.type === 'data').pop();
    ok('S7 a quiet refresh finds a changed transcript without a watcher event', o.v.posted.filter(x => x.type === 'data').length > n0 && m1.data.prompts.some(p => /never announced/.test(p.text)), m1 && m1.data.prompts.length);
    // F3: followClear applies at once
    const n1 = o.v.posted.filter(m => m.type === 'data').length;
    h.set('chatRibbon.followClear', false);
    ok('F3 changing followClear refreshes the ribbon at once', o.v.posted.filter(m => m.type === 'data').length > n1, o.v.posted.length);
    h.dispose();
  });

  // ================= S5: an unfinished scan is not reported as "nothing waiting" =================
  await t('S5', async () => {
    const w = world([]);
    const f = path.join(w.dir, 'long.jsonl');
    write(f, [U(Date.now() - 50 * MIN, 'q'), A(Date.now() - 49 * MIN, 'z'.repeat(5 * MiB) + '\nShall I go on?')]);
    const sc = new waiting.Scanner({ root: w.projects, now: Date.now });
    const rows = sc.scan(true);
    ok('S5 the scan says that it could not check a long chat', sc.incomplete >= 1, { incomplete: sc.incomplete, rows: rows.length });
  });

  // ================= S10: sensitive settings are your own =================
  await t('S10', async () => {
    const stub = (name, info) => ({ workspace: { getConfiguration: () => ({ get: () => (info.workspaceValue !== undefined ? info.workspaceValue : info.workspaceFolderValue !== undefined ? info.workspaceFolderValue : false), inspect: () => ({ defaultValue: false, ...info }) }) } });
    for (const name of ['waitingAlert', 'waitingMaxAgeDays', 'autoRevealDecisions']) {
      ok(`S10 a folder's ${name} is ignored`, cfg.getSetting(stub(name, { workspaceValue: 'evil' }), name) !== 'evil' && cfg.getSetting(stub(name, { workspaceFolderValue: 'evil' }), name) !== 'evil');
    }
    const noInspect = { workspace: { getConfiguration: () => ({ get: () => '/evil/path' }) } };
    ok('S10 without inspect() the two path settings fail closed', cfg.getSetting(noInspect, 'decisionFile') !== '/evil/path' && cfg.getSetting(noInspect, 'projectsDir') !== '/evil/path');
  });

  // ================= F1, F2 =================
  await t('F1', async () => {
    if (!findBrowser()) { skipped++; return console.log('SKIPPED (no Chrome or Edge) F1 page text'); }
    const w = world([{ name: 'one', title: 'Tiny', records: [U(Date.now() - 2 * MIN, 'just one prompt'), A(Date.now() - 1 * MIN, 'ok')] }]);
    const h = start(w); const o = openRibbon(h); const msg = o.last(); h.dispose();
    const html = railPage({ after: `setTimeout(() => { window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg).replace(/<\/script/gi, '<\\/script')} })); document.getElementById('out').textContent = JSON.stringify({ meta: document.getElementById('meta').textContent }); }, 50);` });
    const r = runPage(html, 600, 800);
    ok('F1 one message is "1 message"', /\b1 message\b(?!s)/.test(r.meta) && !/1 messages/.test(r.meta), r.meta);
  });

  await t('F2', async () => {
    const w = world([{ name: 'a', title: 'Alpha' }]);
    const dfile = path.join(w.base, 'dec.jsonl');
    write(dfile, [{ id: 'q1', state: 'open', question: 'First?', asked_at: iso(Date.now()) }]);
    const h = start(w, { settings: { 'chatRibbon.decisionFile': dfile } });
    const v = h.open('chatRibbon.decisions');
    await sleep(5300);                                   // the reveal timer takes its first look
    v.disposers.forEach(f => f());                       // the setting was emptied: VS Code removes the view
    h.log.commands.length = 0; v.shown.length = 0;
    fs.appendFileSync(dfile, JSON.stringify({ id: 'q2', state: 'open', question: 'Second?', asked_at: iso(Date.now()) }) + '\n');
    await sleep(5300);
    ok('F2 a new question after the view was removed asks VS Code to bring the view back', h.log.commands.some(c => c.id === 'chatRibbon.decisions.focus') && v.shown.length === 0, { commands: h.log.commands.map(c => c.id), shown: v.shown });
    h.dispose();
  });

  // ================= the option click on a pinned question still reaches the chat (page -> host -> jump) =================
  await t('pinned option click', async () => {
    const MENU = [{ type: 'tool_use', id: 'm1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which port should the server use?', header: 'Port', options: [{ label: '80' }, { label: '8080' }] }] } }];
    const w = world([{ name: 'menu', title: 'Menu chat', records: [U(Date.now() - 4 * MIN, 'start the server'), A(Date.now() - 3 * MIN, MENU)] }]);
    const h = start(w, { chatLabel: 'Menu chat' });
    const o = openRibbon(h);
    const msg = o.last();
    ok('pinned: the open question carries its own index', msg.data.open.length === 1 && msg.data.open[0].qi === 0, msg.data.open);
    if (findBrowser()) {
      const html = railPage({ after: `setTimeout(() => {
        window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg).replace(/<\/script/gi, '<\\/script')} }));
        const pin = document.querySelector('[data-act-pins]'); if (pin) pin.click();
        const b = document.querySelector('#pins [data-act="goto-q"]'); if (b) b.click();
        document.getElementById('out').textContent = JSON.stringify({ posted: window.__posted.filter(m => m.type === 'jump'), found: !!b });
      }, 50);` });
      const r = runPage(html, 600, 800);
      const j = (r.posted || [])[0];
      ok('pinned: clicking an option posts a jump with a real question index', r.found && j && Number.isInteger(j.i) && j.i >= 0 && j.q === 0 && !('text' in j), r);
      if (j) {
        await o.v.receive(j);
        ok('pinned: the host jumps to that question (its text is searched)', h.log.clipboard.includes('Which port should the server use?'), h.log.clipboard);
      }
    } else { skipped++; console.log('SKIPPED (no Chrome or Edge) pinned option click page check'); }
    h.dispose();
  });

  // ================= one render is bounded: a chat of thousands of prompts is cut to the last 800 =================
  await t('render cap', async () => {
    const base = Date.now() - 6 * 3600000;
    const recs = [];
    for (let i = 0; i < 3000; i++) { recs.push(U(base + i * 1000, 'p' + i)); recs.push(A(base + i * 1000 + 500, i === 2999 ? 'Last one. Should I stop here?' : 'r' + i)); }
    const w = world([{ name: 'many', title: 'Many prompts', records: recs, ageMin: 5 }]);
    const h = start(w);
    const o = openRibbon(h);
    const d = o.last().data;
    ok('render: the page is sent at most 800 prompts and is told the total', d.prompts.length === 800 && d.cutPrompts && d.cutPrompts.total === 3000 && d.cutPrompts.shown === 800, { n: d.prompts.length, cut: d.cutPrompts });
    ok('render: they are the newest, numbered from 0', d.prompts[0].text === 'p2200' && d.prompts[799].text === 'p2999' && d.prompts[799].index === 799 && d.prompts[0].index === 0, [d.prompts[0].text, d.prompts[799].text]);
    ok('render: the open question points at the right (renumbered) prompt', d.open.length === 1 && d.open[0].promptIndex === 799, d.open);
    await o.v.receive({ type: 'copy', i: 799, what: 'prompt' });
    ok('render: a row number of the shown list means that prompt', h.clipboardNow() === 'p2999', h.clipboardNow());
    h.dispose();
  });

  // ================= the waiting scan: a chat skipped for the byte budget is tried again, newest first =================
  await t('scan budget', async () => {
    const w = world([]);
    const mk = (name, ageMin) => {
      const f = path.join(w.dir, UUID(name.charCodeAt(0)) + '.jsonl'), at = Date.now() - ageMin * MIN;
      write(f, [U(at - 5000, 'q ' + name), A(at - 4000, 'filler ' + 'z'.repeat(190 * 1024)), A(at - 3000, 'Shall I go on with ' + name + '?')]);
      fs.utimesSync(f, new Date(at), new Date(at));
    };
    mk('a', 60); mk('b', 50); mk('c', 40);
    const sc = new waiting.Scanner({ root: w.projects, now: Date.now, scanBytesMax: 300 * 1024, minIntervalMs: 0 });
    const r1 = sc.scan(true);
    ok('budget: the budget is hard, so the first scan judges only the newest chat and says two were not judged', r1.length === 1 && sc.incomplete === 2 && sc.stats.bytes <= 300 * 1024, { rows: r1.map(r => r.question), incomplete: sc.incomplete, bytes: sc.stats.bytes });
    sc.scan(true);
    const r3 = sc.scan(true);
    ok('budget: the next scans pick up the ones skipped, newest first', r3.length === 3 && sc.incomplete === 0, { rows: r3.length, incomplete: sc.incomplete });
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a watcher may still hold it */ }
  console.log(`\n${passed} passed, ${failed} failed${skipped ? ', ' + skipped + ' skipped' : ''}`);
  process.exit(failed ? 1 : 0);
})();
