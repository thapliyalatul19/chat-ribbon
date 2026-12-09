// Public add-on API, version 1 (docs/API.md): the object, decision sources, question phrases and the three events.
// The real activate() runs against tests/fake-vscode.js; a fake add-on registers sources, phrases and listeners.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const synthetic = require('./synthetic');
const fake = require('./fake-vscode');
const W = require('../lib/waiting');
const A = require('../lib/api');

let passed = 0; const failed = [];
const ok = (cond, what) => { if (!cond) throw new Error(what); };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// activate() is run by fake.start(); this wrapper keeps what it returned.
let lastApi;
const origLoad = Module._load;
Module._load = function (req, ...a) {
  const r = origLoad.call(this, req, ...a);
  if (typeof req === 'string' && /extension\.js$/.test(req) && r && typeof r.activate === 'function' && !r.wrapped) {
    return { ...r, wrapped: true, activate: ctx => { lastApi = r.activate(ctx); return lastApi; } };
  }
  return r;
};

function setup(opts = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-api-'));
  const workspace = path.join(tmp, 'ws'); fs.mkdirSync(workspace);
  const data = synthetic.build({ root: path.join(tmp, 'projects'), workspace });
  const settings = { 'chatRibbon.projectsDir': data.root, ...(opts.noFile ? {} : { 'chatRibbon.decisionFile': data.decisionFile }), ...(opts.settings || {}) };
  const h = fake.start({ workspace, chatLabel: synthetic.TITLE, settings });
  return { h, api: lastApi, data, tmp };
}
async function t(name, fn, opts) {
  let s = null;
  try { s = setup(opts); await fn(s); passed++; console.log('ok   ' + name); }
  catch (e) { failed.push(name); console.log('FAIL ' + name + '\n       ' + (e && e.message || e)); }
  finally { if (s) { await sleep(0); s.h.dispose(); try { fs.rmSync(s.tmp, { recursive: true, force: true }); } catch { /* a watcher may still hold it */ } } }
}

const row = (id, q, extra) => ({ id, state: 'open', question: q, options: ['yes', { key: 'no', label: 'No thanks' }], asked_at: '2026-03-02T10:00:00Z', ...extra });
// A fake add-on source with call counts.
function source(id, rows, extra = {}) {
  const s = { id, label: 'Label ' + id, calls: 0, answers: [], drops: [], keeps: [], rows,
    list() { s.calls++; return typeof s.rows === 'function' ? s.rows() : s.rows; },
    answer(rid, text) { s.answers.push([rid, text]); return { ok: true }; }, ...extra };
  return s;
}
const decisionsOf = h => { const v = h.open('chatRibbon.decisions'); return v; };
const openIds = v => (v.last('data') ? v.last('data').open.map(r => r.id) : []);
const askedBy = v => v.last('data').open.map(r => r.asker);
const pageId = (v, text) => { const r = v.last('data').open.find(x => x.question === text); ok(r, 'no row with the question ' + text); return r.id; };

(async () => {
  // ---------------- Step 1: the object ----------------
  await t('activate() returns the version 1 object with the register calls and the three events', ({ api }) => {
    ok(api && typeof api === 'object', 'activate returned ' + api);
    eq(api.version, 1, 'version');
    for (const f of ['registerDecisionSource', 'registerQuestionPhrases', 'onDidRender', 'onDidSelectPrompt', 'onDidAnswer']) ok(typeof api[f] === 'function', f + ' is not a function');
  });
  await t('register calls return Disposables; a source id that breaks the rule is refused with the rule named', ({ api }) => {
    const d = api.registerDecisionSource(source('good-1', []));
    ok(d && typeof d.dispose === 'function', 'no Disposable');
    d.dispose(); d.dispose();
    const p = api.registerQuestionPhrases(['shall we']);
    ok(p && typeof p.dispose === 'function', 'no Disposable for phrases'); p.dispose();
    for (const bad of ['Bad', '', '-x', 'a_b', 'a'.repeat(41), 'sp ace', 5, undefined]) {
      let msg = null;
      try { api.registerDecisionSource(source(bad, [])); } catch (e) { msg = e.message; }
      ok(msg && msg.includes('/^[a-z0-9][a-z0-9-]{0,39}$/'), `id ${JSON.stringify(bad)} was not refused with the rule: ${msg}`);
    }
    api.registerDecisionSource(source('a'.repeat(40), [])).dispose();
    let m2 = null; try { api.registerDecisionSource(source('file', [])); } catch (e) { m2 = e.message; }
    ok(m2 && /file/.test(m2) && /built-in/.test(m2), "the id 'file' was not refused: " + m2);
    const keep = api.registerDecisionSource(source('twice', []));
    let m3 = null; try { api.registerDecisionSource(source('twice', [])); } catch (e) { m3 = e.message; }
    ok(m3 && /already registered/.test(m3), 'a second source with the same id was not refused: ' + m3);
    keep.dispose();
    api.registerDecisionSource(source('twice', [])).dispose();     // free again after dispose
    let m4 = null; try { api.registerDecisionSource({ id: 'nofn', label: 'x' }); } catch (e) { m4 = e.message; }
    ok(m4, 'a source without list and answer was accepted');
  });
  await t('the api object is built from lib/api.js with a stub EventEmitter (nothing from vscode at module top)', () => {
    class Em { constructor() { this.ls = []; this.event = l => { this.ls.push(l); return { dispose() {} }; }; } fire(x) { this.ls.forEach(l => l(x)); } }
    const hub = new A.DecisionHub({}), phrases = new A.PhraseSet();
    const { api, events } = A.createApi({ EventEmitter: Em, hub, phrases, log() {} });
    const got = []; api.onDidAnswer(e => got.push(e));
    events.answer('s', 'r', 'yes', true);
    eq(got, [{ sourceId: 's', rowId: 'r', answer: 'yes', ok: true }], 'event through the stub');
    ok(!/require\(['"]vscode['"]\)/.test(fs.readFileSync(path.join(__dirname, '..', 'lib', 'api.js'), 'utf8')), 'lib/api.js imports vscode');
  });

  // ---------------- Step 2: decision sources ----------------
  await t('the decisions file is the built-in source: with no add-on its open rows show as before', async ({ h, data }) => {
    const v = decisionsOf(h);
    const file = fs.readFileSync(data.decisionFile, 'utf8');
    const want = require('../lib/decisionfile').openList(require('../lib/decisionfile').parse(file)).map(r => r.id);
    ok(want.length > 0, 'the invented file has no open row');
    eq(openIds(v), want, 'open ids');
  });
  await t('two sources with the same row id both show; each answer reaches its own source', async ({ h, api }) => {
    const a = source('alpha', [row('r1', 'Alpha question?')]), b = source('beta', [row('r1', 'Beta question?')]);
    api.registerDecisionSource(a); api.registerDecisionSource(b);
    const v = decisionsOf(h);
    const ids = openIds(v);
    ok(ids.length === new Set(ids).size, 'page ids are not unique: ' + JSON.stringify(ids));
    const ia = pageId(v, 'Alpha question?'), ib = pageId(v, 'Beta question?');
    ok(ia !== ib, 'two rows share one page id');
    v.receive({ type: 'answer', id: ib, text: 'yes' });
    await sleep(30);
    eq(b.answers, [['r1', 'yes']], 'beta got the answer'); eq(a.answers, [], 'alpha got nothing');
    const res = v.last('result'); ok(res && res.id === ib && res.saved === true, 'no saved result: ' + JSON.stringify(res));
    v.receive({ type: 'answer', id: ia, text: 'no' });
    await sleep(30);
    eq(a.answers, [['r1', 'no']], 'alpha got its answer');
  });
  await t('the Waiting on you bar lists the same rows; an answer there routes too', async ({ h, api }) => {
    const a = source('alpha', [row('r1', 'Alpha question?')]);
    api.registerDecisionSource(a);
    const rail = h.open('chatRibbon.promptRail');
    const bar = rail.last('data').ledger;
    const hit = bar.waiting.find(w => w.question === 'Alpha question?');
    ok(hit, 'the bar has no row of the add-on: ' + JSON.stringify(bar.waiting.map(w => w.question)));
    rail.receive({ type: 'answerDecision', id: hit.id, text: 'yes', dk: bar.dk });
    await sleep(30);
    eq(a.answers, [['r1', 'yes']], 'answer from the bar');
    ok(rail.last('result').saved === true, 'no saved result in the bar');
  });
  await t('{ok:false} shows the message and keeps the row open; a throwing or rejecting answer says it could not save', async ({ h, api }) => {
    const a = source('alpha', [row('r1', 'Q one?'), row('r2', 'Q two?'), row('r3', 'Q three?')], {
      answer(rid) { if (rid === 'r1') return { ok: false, message: 'Not today' }; if (rid === 'r2') throw new Error('boom'); return Promise.reject(new Error('nope')); } });
    api.registerDecisionSource(a);
    const v = decisionsOf(h);
    const want = {};
    for (const [q, msg] of [['Q one?', 'Not today'], ['Q two?', 'Label alpha: could not save the answer'], ['Q three?', 'Label alpha: could not save the answer']]) {
      const id = pageId(v, q);
      v.receive({ type: 'answer', id, text: 'yes' }); await sleep(30);
      const r = v.last('result'); ok(r && r.id === id && r.saved === false && r.message === msg, `${q}: ${JSON.stringify(r)}`);
      ok(openIds(v).includes(id), q + ' left the open list');
    }
  });
  await t('a throwing source, a rejecting source and one that never answers do not blank the view; one log line each', async ({ h, api }) => {
    const good = source('good', [row('g1', 'Good one?')]);
    const t1 = source('thrower', null, { list() { throw new Error('bad list'); } });
    const t2 = source('rejecter', null, { list() { return Promise.reject(new Error('rejected')); } });
    const t3 = source('hanger', null, { list() { return new Promise(() => {}); } });
    for (const s of [t1, t2, t3, good]) api.registerDecisionSource(s);
    const v = decisionsOf(h);
    await sleep(5300);                       // the 5 second limit of a slow list()
    v.receive({ type: 'ready' }); await sleep(20);
    const qs = v.last('data').open.map(r => r.question);
    ok(qs.includes('Good one?'), 'the good source vanished');
    ok(v.last('data').open.length > 1, 'the decisions file rows vanished');
    for (const id of ['thrower', 'rejecter', 'hanger']) ok(h.log.output.filter(l => l.includes(`decision source '${id}'`)).length === 1, `log lines for ${id}: ` + JSON.stringify(h.log.output.filter(l => l.includes(id))));
  });
  await t('disposing a source removes its rows at once; the context key follows file and sources', async ({ h, api }) => {
    const a = source('alpha', [row('r1', 'Alpha question?')]);
    const d = api.registerDecisionSource(a);
    const v = decisionsOf(h);
    ok(v.last('data').open.some(r => r.question === 'Alpha question?'), 'row not shown');
    d.dispose(); await sleep(20);
    ok(!v.last('data').open.some(r => r.question === 'Alpha question?'), 'row still shown after dispose');
  });
  await t('with no file and no source the decisions view stays hidden; a source shows it; disposing hides it again', async ({ h, api }) => {
    eq(h.log.contexts['chatRibbon.hasDecisionFile'], false, 'context at start');
    const d = api.registerDecisionSource(source('alpha', [row('r1', 'Only one?')]));
    await sleep(20);
    eq(h.log.contexts['chatRibbon.hasDecisionFile'], true, 'context with a source');
    const v = decisionsOf(h);
    eq(v.last('data').open.map(r => r.question), ['Only one?'], 'rows');
    d.dispose(); await sleep(20);
    eq(h.log.contexts['chatRibbon.hasDecisionFile'], false, 'context after dispose');
    const rail = h.open('chatRibbon.promptRail');
    ok(!rail.last('data').ledger, 'the bar is drawn with no file and no source');
  }, { noFile: true });
  await t('rows are grouped by label, oldest asked_at first inside a group', async ({ h, api }) => {
    const a = source('alpha', [row('a1', 'A late?', { asked_at: '2026-03-02T12:00:00Z' }), row('a2', 'A early?', { asked_at: '2026-03-02T08:00:00Z' })], { label: 'Group A' });
    const b = source('beta', [row('b1', 'B mid?', { asked_at: '2026-03-02T09:00:00Z' }), row('b2', 'B early?', { asked_at: '2026-03-02T07:00:00Z' })], { label: 'Group B' });
    api.registerDecisionSource(a); api.registerDecisionSource(b);
    const v = decisionsOf(h);
    const qs = v.last('data').open.map(r => r.question).filter(q => /^[AB] /.test(q));
    eq(qs, ['B early?', 'B mid?', 'A early?', 'A late?'], 'order (a group with the oldest question first)');
  }, { noFile: true });
  await t('list() is asked at most once per 2 s per source; a change event is answered once the gap is over', async ({ h, api }) => {
    const listeners = []; let n = 0;
    const a = source('alpha', () => [row('r' + (++n), 'Q' + n + '?')], { onDidChange: l => { listeners.push(l); return { dispose() {} }; } });
    api.registerDecisionSource(a);
    const v = decisionsOf(h);
    for (let i = 0; i < 6; i++) { v.receive({ type: 'ready' }); h.open('chatRibbon.promptRail'); }
    await sleep(100);
    eq(a.calls, 1, 'list() calls after many refreshes');
    listeners.forEach(l => l());
    await sleep(100);
    eq(a.calls, 1, 'list() called again inside the 2 s gap');
    await sleep(2200);
    eq(a.calls, 2, 'list() after the gap');
    ok(v.last('data').open.some(r => r.question === 'Q2?'), 'the new rows did not reach the view');
  }, { noFile: true });
  await t('Drop and Keep go to a source that has them; rows say which buttons exist; the others are untouched', async ({ h, api }) => {
    const a = source('alpha', [row('r1', 'Has both?')], { drop(r) { a.drops.push(r); }, keep(r) { a.keeps.push(r); } });
    const b = source('beta', [row('r1', 'Has none?')]);
    api.registerDecisionSource(a); api.registerDecisionSource(b);
    const v = decisionsOf(h);
    const ra = v.last('data').open.find(r => r.question === 'Has both?'), rb = v.last('data').open.find(r => r.question === 'Has none?');
    ok(ra.canDrop === true && ra.canKeep === true && rb.canDrop === false && rb.canKeep === false, 'button flags: ' + JSON.stringify([ra.canDrop, ra.canKeep, rb.canDrop, rb.canKeep]));
    v.receive({ type: 'drop', id: ra.id }); v.receive({ type: 'keep', id: ra.id }); v.receive({ type: 'drop', id: rb.id });
    await sleep(30);
    eq(a.drops, ['r1'], 'drop'); eq(a.keeps, ['r1'], 'keep');
  }, { noFile: true });
  await t('rows are size-capped: 500 rows per source, 12,000 characters of text', async ({ h, api }) => {
    const rows = []; for (let i = 0; i < 600; i++) rows.push(row('r' + i, i === 0 ? 'x'.repeat(20000) : 'Q' + i + '?'));
    api.registerDecisionSource(source('big', rows));
    const v = decisionsOf(h);
    const open = v.last('data').open;
    eq(open.length, 500, 'rows'); eq(open[0].question.length, 12000, 'text length');
  }, { noFile: true });

  // ---------------- Step 3: phrases ----------------
  await t('phrases: "Let me know which one." counts after registering "let me know", not before; whole words; dispose removes', () => {
    const ps = new A.PhraseSet();
    ok(W.lastQuestionLine('Done.\n\nLet me know which one.', ps) === null, 'matched with no phrase');
    const d = ps.add(['let me know', 'SHALL I']);
    ok(W.lastQuestionLine('Done.\n\nLet me know which one.', ps) === 'Let me know which one.', 'not matched after registering');
    ok(W.lastQuestionLine('Done.\n\nLET ME KNOW', ps) === 'LET ME KNOW', 'not case-insensitive');
    ok(W.lastQuestionLine('I will marshall it now.', ps) === null, 'shall i matched inside marshall it');
    ok(W.lastQuestionLine('Shall I go on.', ps) !== null, 'shall i missed');
    ok(W.lastQuestionLine('Let me know which one.\n\nAll finished.', ps) === null, 'a phrase on an earlier line counted');
    ok(W.lastQuestionLine('Ready?', ps) === 'Ready?', 'the ? rule changed');
    ok(W.lastQuestionLine('```\nlet me know\n```', ps) === null, 'a fenced line counted');
    d(); eq(ps.size, 0, 'groups after dispose');
    ok(W.lastQuestionLine('Let me know which one.', ps) === null, 'matched after dispose');
    const big = []; for (let i = 0; i < 250; i++) big.push('phrase number ' + i);
    const d2 = ps.add(['', 'x'.repeat(81), 5, ...big]);
    ok(ps.test('phrase number 199') && !ps.test('phrase number 200'), '200 phrases per call');
    ok(!ps.test('x'.repeat(81)), 'a phrase over 80 chars counted');
    d2();
    const d3 = ps.add(['a'.repeat(80)]); ok(ps.test('a'.repeat(80)), '80 chars is allowed'); d3();
  });
  await t('phrases through the API change the Chats waiting on you list at once and back on dispose', async ({ h, api, data }) => {
    const dir = path.join(data.root, 'C--Work-phrasetest'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, '99990000-0000-4000-8000-000000000001.jsonl');
    const iso = ms => new Date(ms).toISOString(), now = Date.now();
    fs.writeFileSync(f, [{ type: 'user', timestamp: iso(now - 9e5), cwd: 'C:\\Work\\phrasetest', message: { role: 'user', content: 'go' } },
      { type: 'assistant', timestamp: iso(now - 6e5), cwd: 'C:\\Work\\phrasetest', message: { role: 'assistant', content: [{ type: 'text', text: 'Both are ready.\n\nLet me know which one.' }] } }].map(x => JSON.stringify(x)).join('\n') + '\n');
    fs.utimesSync(f, new Date(now - 6e5), new Date(now - 6e5));
    const v = h.open('chatRibbon.waiting');
    const has = () => (v.last('data') ? v.last('data').rows : []).some(r => r.project === 'phrasetest');
    ok(!has(), 'waiting before any phrase');
    const d = api.registerQuestionPhrases(['let me know']);
    ok(has(), 'not waiting after registering the phrase: ' + JSON.stringify(v.last('data')));
    d.dispose();
    ok(!has(), 'still waiting after dispose');
  });

  // ---------------- Step 3: events ----------------
  await t('onDidRender, onDidSelectPrompt and onDidAnswer fire with the contract fields; a throwing listener is logged and the ribbon still draws', async ({ h, api, data }) => {
    const render = [], select = [], answer = [];
    api.onDidRender(() => { throw new Error('listener broke'); });
    api.onDidRender(e => render.push(e)); api.onDidSelectPrompt(e => select.push(e)); api.onDidAnswer(e => answer.push(e));
    const src = source('alpha', [row('r1', 'Alpha question?')]);
    api.registerDecisionSource(src);
    const rail = h.open('chatRibbon.promptRail', { ready: false });
    render.length = 0; rail.posted.length = 0;
    rail.receive({ type: 'refresh' });
    const d = rail.last('data');
    ok(d && d.data.prompts.length === 47, 'the ribbon did not draw');
    ok(render.length >= 1, 'no render event');
    const e = render[render.length - 1];
    eq(Object.keys(e).sort(), ['chatId', 'promptCount', 'waitingCount'], 'render fields');
    ok(e.chatId === path.basename(d.file, '.jsonl') && e.promptCount === 47 && e.waitingCount === d.ledger.waiting.length && e.waitingCount > 0, 'render values ' + JSON.stringify(e));
    ok(h.log.output.some(l => l.includes('add-on listener failed')), 'a throwing listener was not logged');
    rail.receive({ type: 'navSelect', index: 3 });
    eq(select, [{ chatId: e.chatId, index: 3 }], 'select event');
    rail.receive({ type: 'navSelect', index: 9999 });
    eq(select.length, 1, 'a bad index fired an event');
    const id = rail.last('data').ledger.waiting.find(w => w.question === 'Alpha question?').id;
    rail.receive({ type: 'answerDecision', id, text: 'yes' });
    await sleep(30);
    eq(answer, [{ sourceId: 'alpha', rowId: 'r1', answer: 'yes', ok: true }], 'answer event (add-on)');
    const fid = rail.last('data').ledger.waiting.find(w => w.question !== 'Alpha question?').id;
    rail.receive({ type: 'answerDecision', id: fid, text: 'Yes', dk: rail.last('data').ledger.dk });
    eq(answer.length, 2, 'file answer event');
    ok(answer[1].sourceId === 'file' && answer[1].rowId === fid && answer[1].ok === true, JSON.stringify(answer[1]));
  });

  console.log(`\n${passed} passed, ${failed.length} failed`);
  Module._load = origLoad;
  process.exit(failed.length ? 1 : 0);
})();
