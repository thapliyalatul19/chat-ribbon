// Release checks: the Waiting on you bar without a decision file, the empty states, how the header says the chat was chosen,
// question labels, no chat text in the log, folder settings ignored, and no file opened outside the projects folder and the
// decision file. The extension's real activate() runs against tests/fake-vscode.js on invented chats.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const pkg = require('../package.json');
const rail = require('../lib/rail');
const cfg = require('../lib/config');
const state = require('../lib/session-state');
const fake = require('./fake-vscode');
const { findBrowser, runPage } = require('./browser');
const { railPage, root: extRoot } = require('./pagebuilder');

let passed = 0, failed = 0;
const ok = (what, cond, got) => { if (cond) { passed++; console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (got !== undefined ? '\n       got ' + JSON.stringify(got) : '')); } };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-rel-'));
let n = 0;
const MIN = 60000;
const iso = ms => new Date(ms).toISOString();
const U = (ms, text) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: text } });
const A = (ms, content) => ({ type: 'assistant', timestamp: iso(ms), message: { role: 'assistant', content: typeof content === 'string' ? [{ type: 'text', text: content }] : content } });
const MENU = [{ type: 'tool_use', id: 'm1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which port should the server use?', header: 'Port', options: [{ label: '80' }, { label: '8080' }] }] } }];

// chats: [{ name, title, ageMin, folder: 'ws'|'other', records }]
function world(chats, { openFolder = true } = {}) {
  const base = path.join(tmp, 'w' + (++n));
  const workspace = path.join(base, 'ws'), projects = path.join(base, 'projects');
  fs.mkdirSync(workspace, { recursive: true }); fs.mkdirSync(projects);
  const files = {};
  for (const c of chats) {
    const dir = path.join(projects, c.folder === 'other' ? 'some-other-folder' : rail.projectDirName(workspace));
    fs.mkdirSync(dir, { recursive: true });
    const at = Date.now() - (c.ageMin || 0) * MIN;
    const recs = c.records || [U(at - 2000, 'invented prompt ' + c.name), A(at - 1000, 'Done.')];
    const f = path.join(dir, c.name + '.jsonl');
    fs.writeFileSync(f, (c.title ? [{ type: 'custom-title', customTitle: c.title }] : []).concat(recs).map(r => JSON.stringify(r)).join('\n') + '\n');
    fs.utimesSync(f, new Date(at), new Date(at));
    files[c.name] = f;
  }
  return { workspace: openFolder ? workspace : undefined, projects, files, base };
}
const start = (w, extra = {}) => fake.start({ workspace: w.workspace, installed: extra.installed, settings: { 'chatRibbon.projectsDir': w.projects, ...(extra.settings || {}) } });
const open = h => { const v = h.open('chatRibbon.promptRail'); return { v, last: () => v.last('data') }; };
const head = m => m && m.match && m.match.text;
const sidOf = (m, f) => { const x = (m.sessions || []).find(y => y.file === f); return x && x.sid; };

// What the real ribbon page draws for a posted message.
function draw(msg) {
  const html = railPage({ after: `setTimeout(() => {
    window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(msg).replace(/<\/script/gi, '<\\/script')} }));
    const pin = document.querySelector('[data-act-pins]'); const closed = pin ? pin.textContent : '';
    if (pin) pin.click();
    const all = s => [...document.querySelectorAll(s)].map(e => e.textContent.replace(/\\s+/g, ' ').trim());
    document.getElementById('out').textContent = JSON.stringify({ title: document.getElementById('title').textContent, meta: document.getElementById('meta').textContent,
      closed, bar: all('#pins .pinhead'), heads: all('#pins .qhead'), tags: all('.qtag'), empty: all('#rail .empty'), kind: (document.querySelector('#rail .empty') || { dataset: {} }).dataset.kind || null });
  }, 50);` });
  return runPage(html, 600, 800);
}
const browser = !!findBrowser();
const page = (what, msg, check) => { if (!browser) return console.log('SKIPPED (no Chrome or Edge) ' + what); const r = draw(msg); ok(what, check(r), r); };

(async () => {
  // ---- 1. the Waiting on you bar without a decision file ----
  {
    const w = world([{ name: 'prose', title: 'Footer work', records: [U(Date.now() - 9000, 'tidy the footer'), A(Date.now() - 8000, 'Two styles exist.\nShould I keep the grey one?')] }]);
    const h = start(w); const m = open(h).last();
    ok('bar: no decision file set, the chat\'s unanswered question is posted for the bar', m.ledger === null && m.data.open.length === 1, { ledger: m.ledger, open: m.data.open });
    page('bar: the page draws "Waiting on you" without a decision file, labelled "Possible question"', m, r => /Waiting on you 1/.test(r.bar[0] || '') && /Possible question: Should I keep/.test(r.closed) && /^\?Possible question/.test(r.heads[0] || '') && /1 possible question waiting on you/.test(r.tags[0] || ''));
    h.dispose();
  }
  // ---- 4. explicit and inferred questions ----
  {
    const w = world([{ name: 'menu', title: 'Server', records: [U(Date.now() - 9000, 'start the server'), A(Date.now() - 8000, MENU)] }]);
    const h = start(w); const m = open(h).last();
    page('labels: a menu question is "Answer requested" in the bar', m, r => /Answer requested: Which port/.test(r.closed) && /^\?Answer requested/.test(r.heads[0] || ''));
    h.dispose();
    const w2 = world([
      { name: 'menu', ageMin: 5, records: [U(Date.now() - 400000, 'a'), A(Date.now() - 300000, MENU)] },
      { name: 'prose', ageMin: 10, records: [U(Date.now() - 700000, 'b'), A(Date.now() - 600000, 'Shall I continue?')] }]);
    const h2 = start(w2); const v = h2.open('chatRibbon.waiting');
    const rows = (v.last('data') || { rows: [] }).rows;
    ok('labels: the waiting list carries which kind each question is', JSON.stringify(rows.map(r => r.kind)) === '["prose","ask"]', rows);
    const js = fs.readFileSync(path.join(extRoot, 'media/waiting.js'), 'utf8');
    ok('labels: the waiting list page names both kinds', js.includes("r.kind === 'ask' ? 'Answer requested' : 'Possible question'"));
    h2.dispose();
  }
  // ---- 2. empty states ----
  {
    const cases = [
      ['not-installed', world([]), {}, 'Claude Code is not installed'],
      ['no-transcripts', world([]), { installed: ['anthropic.claude-code'] }, 'No Claude Code chats found'],
      ['no-folder-match', world([{ name: 'x', folder: 'other', title: 'Elsewhere' }]), {}, 'No chat matches the open folder'],
    ];
    const bad = world([]); const notDir = path.join(bad.base, 'a-file'); fs.writeFileSync(notDir, 'x'); bad.projects = notDir;
    cases.push(['unreadable', bad, {}, 'Projects folder cannot be read']);
    for (const [kind, w, extra, title] of cases) {
      const h = start(w, extra); const m = open(h).last();
      ok(`empty: ${kind} is posted with a next step`, m.file === null && m.empty && m.empty.kind === kind && m.empty.head === title && m.empty.next.length > 0, m && m.empty);
      page(`empty: the page says "${title}"`, m, r => r.title === title && r.kind === kind && r.empty[0].includes(title));
      h.dispose();
    }
    const w = world([{ name: 'x', folder: 'other', title: 'Elsewhere' }]);
    const h = start(w); const o = open(h);
    const e = o.last().empty;
    ok('empty: the next step names Pick session and the editor tab', /Chat Ribbon: Pick session/.test(e.next[0]) && /editor tab to jump/.test(e.next[1]), e);
    ok('empty: another folder\'s chat is still listed for picking', o.last().sessions.length === 1);
    o.v.receive({ type: 'pick', sid: sidOf(o.last(), w.files.x) });
    ok('empty: picking it shows it as "Selected: Elsewhere"', head(o.last()) === 'Selected: Elsewhere' && o.last().empty === null, o.last().match);
    h.dispose();
    const nf = world([{ name: 'x', folder: 'other', title: 'Elsewhere' }], { openFolder: false });
    const h2 = start(nf); const m2 = open(h2).last();
    ok('empty: with no folder open the newest chat is still followed', head(m2) === 'Following: Elsewhere', m2.match);
    h2.dispose();
  }
  // ---- 3. how the chat was chosen ----
  {
    const w = world([{ name: 'a', title: 'Alpha', ageMin: 1 }, { name: 'b', title: 'Beta', ageMin: 10 }]);
    const h = start(w); const o = open(h);
    ok('header: automatic is "Following: <title>"', head(o.last()) === 'Following: Alpha', o.last().match);
    page('header: the page shows it', o.last(), r => r.title === 'Following: Alpha');
    h.focusTab('Beta');
    ok('header: the focused chat tab is followed', head(o.last()) === 'Following: Beta' && o.last().file === w.files.b, o.last().match);
    h.focusTab('Never heard of it');
    ok('header: a chat tab with no matching chat says "No chat matches - pick one"', head(o.last()) === 'No chat matches - pick one', o.last().match);
    page('header: the page names the chat still on screen', o.last(), r => r.title === 'No chat matches - pick one' && r.meta.startsWith('showing Beta'));
    h.focusTab('Preview of notes', 'mainThreadWebview-markdown.preview');
    ok('header: another extension\'s page changes nothing', head(o.last()) === 'No chat matches - pick one');
    o.v.receive({ type: 'pick', sid: sidOf(o.last(), w.files.a) });
    ok('header: a picked chat is "Selected: <title>"', head(o.last()) === 'Selected: Alpha', o.last().match);
    h.dispose();

    const two = world([{ name: 'a', title: 'Same name', ageMin: 5 }, { name: 'b', title: 'Same name', ageMin: 9 }]);
    const h2 = start(two); const o2 = open(h2);
    h2.focusTab('Same name');
    ok('header: two chats with the tab\'s title say "Several chats match - pick one"', head(o2.last()) === 'Several chats match - pick one', o2.last().match);
    h2.dispose();

    const live = world([{ name: 'a', title: 'One', ageMin: 0 }, { name: 'b', title: 'Two', ageMin: 1 }]);
    const h3 = start(live);
    ok('header: two chats being written now, no tab to tell them apart, is not certainty', head(open(h3).last()) === 'Several chats match - pick one');
    h3.dispose();

    const t = Date.now();
    const cleared = world([
      { name: 'first', title: 'Long job', ageMin: 1.5, records: [U(t - 200000, 'begin'), A(t - 190000, 'ok')] },
      { name: 'second', title: 'Long job', ageMin: 0, records: [U(t - 60000, '<command-name>/clear</command-name>'), A(t - 59000, 'cleared'), U(t - 50000, 'go on'), A(t - 40000, 'ok')] }]);
    const h4 = start(cleared); const o4 = open(h4);
    ok('header: one chat cleared with /clear is one chat when followed', head(o4.last()) === 'Following: Long job', o4.last().match);
    h4.focusTab('Long job');
    ok('header: and one chat when its tab is focused', head(o4.last()) === 'Following: Long job', o4.last().match);
    h4.dispose();

    const old = world([{ name: 'a', title: 'Last week', ageMin: 3000 }]);
    const h5 = start(old); const o5 = open(h5);
    ok('header: a chat nobody has written for a long time is "Saved chat: <title>"', head(o5.last()) === 'Saved chat: Last week', o5.last().match);
    o5.v.receive({ type: 'pick', sid: sidOf(o5.last(), old.files.a) });
    ok('header: and so is picking it', head(o5.last()) === 'Saved chat: Last week');
    h5.dispose();
    ok('header: 29 minutes is still followed, 31 is saved', [29, 31].map(m => state.headerState({ mtime: 0, now: m * MIN, title: 'x' }).kind).join() === 'following,saved');
  }
  // ---- 5. nothing you wrote reaches the log ----
  {
    const secret = 'zebrawombat';
    const w = world([{ name: 'a', title: secret + ' title', records: [U(Date.now() - 9000, secret + ' please fix it'), A(Date.now() - 8000, 'Done.')] }]);
    const h = start(w); const o = open(h);
    h.focusTab(secret + ' title'); h.focusTab(secret + ' unknown');
    h.focusTab(secret + ' title');
    await o.v.receive({ type: 'jump', i: 0, text: secret + ' please fix it' });
    await o.v.receive({ type: 'jump', i: 0, q: 0 });
    await h.run('chatRibbon.nextPrompt'); await h.providers.get('chatRibbon.promptRail').nav.idle();
    h.vscode.commands.executeCommand = async () => { throw new Error('failed on ' + secret); };
    await o.v.receive({ type: 'jump', i: 0 });
    ok('log: the search was really run', h.log.clipboard.includes(secret + ' please fix it') && h.log.output.some(l => /jump: searched \d+ chars/.test(l)), h.log.output);
    ok('log: no searched, prompt or title text in the output log', !h.log.output.some(l => l.includes(secret)), h.log.output.filter(l => l.includes(secret)));
    h.dispose();
  }
  // ---- 6. a folder's settings cannot redirect reads or writes ----
  {
    const props = pkg.contributes.configuration.properties;
    const keys = ['chatRibbon.projectsDir', 'chatRibbon.decisionFile', 'housePanel.projectsDir', 'housePanel.decisionFile'];
    ok('scope: both names of both settings are machine scope', keys.every(k => props[k].scope === 'machine'), keys.map(k => props[k].scope));
    // A VS Code that hands out a folder value anyway: get() returns it, inspect() reports it as the workspace's.
    const stub = values => ({ workspace: { getConfiguration: s => ({
      get: k => { const v = values[s + '.' + k] || {}; return v.workspaceFolderValue ?? v.workspaceValue ?? v.globalValue ?? v.defaultValue; },
      inspect: k => ({ defaultValue: '', ...values[s + '.' + k] }) }) } });
    for (const name of ['projectsDir', 'decisionFile']) {
      ok(`scope: a workspace value of ${name} is ignored`, cfg.getSetting(stub({ ['chatRibbon.' + name]: { workspaceValue: 'evil', workspaceFolderValue: 'evil2' } }), name) === '');
      ok(`scope: a workspace value of the old ${name} key is ignored`, cfg.getSetting(stub({ ['housePanel.' + name]: { workspaceValue: 'evil' } }), name) === '');
      ok(`scope: your own ${name} wins over the workspace`, cfg.getSetting(stub({ ['chatRibbon.' + name]: { globalValue: 'mine', workspaceValue: 'evil' } }), name) === 'mine');
      ok(`scope: your own old ${name} key still counts`, cfg.getSetting(stub({ ['chatRibbon.' + name]: { workspaceValue: 'evil' }, ['housePanel.' + name]: { globalValue: 'mine-old' } }), name) === 'mine-old');
    }
  }
  // ---- 7. what the code opens ----
  {
    const synthetic = require('./synthetic');
    const base = path.join(tmp, 'files'); const workspace = path.join(base, 'ws'); fs.mkdirSync(workspace, { recursive: true });
    const data = synthetic.build({ root: path.join(base, 'projects'), workspace });
    const seen = new Set(), orig = {};
    const names = ['readFileSync', 'openSync', 'readdirSync', 'statSync', 'existsSync', 'appendFileSync', 'writeFileSync', 'watch', 'readFile', 'open', 'createReadStream', 'createWriteStream', 'writeFile', 'appendFile', 'unlinkSync', 'renameSync'];
    const allowed = p => [data.root, path.join(path.dirname(data.root), 'sessions'), data.decisionFile, extRoot].some(a => p === path.resolve(a) || p.startsWith(path.resolve(a) + path.sep));
    const h = fake.start({ workspace, installed: ['anthropic.claude-code'], settings: { 'chatRibbon.projectsDir': data.root, 'chatRibbon.decisionFile': data.decisionFile } });
    const writes = [];
    for (const f of names) { orig[f] = fs[f]; fs[f] = function (p, ...a) { if (typeof p === 'string') { seen.add(path.resolve(p)); if (/write|append|unlink|rename/i.test(f)) writes.push(path.resolve(p)); } return orig[f].call(this, p, ...a); }; }
    try {
      const o = open(h); const d = h.open('chatRibbon.decisions'); h.open('chatRibbon.waiting');
      h.focusTab(data.title);
      for (const c of pkg.contributes.commands) await h.run(c.command);
      await h.providers.get('chatRibbon.promptRail').nav.idle();
      o.v.receive({ type: 'pick', sid: sidOf(o.last(), data.files.part2) });
      d.receive({ type: 'answer', id: 'walk-2', text: 'Blue' });
      h.dispose();
    } finally { for (const f of names) fs[f] = orig[f]; }
    const outside = [...seen].filter(p => !allowed(p));
    ok(`files: ${seen.size} paths opened, none outside the projects folder, its sessions folder and the decision file`, seen.size > 3 && outside.length === 0, outside.slice(0, 5));
    ok('files: the only file written is the decision file', writes.length > 0 && writes.every(p => p === path.resolve(data.decisionFile)), writes.slice(0, 5));
  }

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a watcher may still hold it */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
