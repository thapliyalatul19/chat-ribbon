// B5 aggregate resource bounds: a blocker an independent re-check found only partly fixed in the first safety round. Each case was run RED on the earlier code before its fix. Fixtures: invented names under the temp folder.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const rail = require('../lib/rail');
const waiting = require('../lib/waiting');
const state = require('../lib/session-state');
const safefs = require('../lib/safefs');
const actions = require('../lib/actions');
const fake = require('./fake-vscode');

let passed = 0, failed = 0;
const ok = (what, cond, got) => { if (cond) { passed++; console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (got !== undefined ? '\n       got ' + JSON.stringify(got).slice(0, 300) : '')); } };
async function t(what, fn) { try { await fn(); } catch (e) { failed++; console.log('FAIL ' + what + '\n       threw ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); } }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-'));
const MIN = 60000, MiB = 1048576;
const iso = ms => new Date(ms).toISOString();
const U = (ms, text) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: text } });
const A = (ms, text) => ({ type: 'assistant', timestamp: iso(ms), message: { role: 'assistant', content: [{ type: 'text', text }] } });
const UUID = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
function countReads(fn) {
  const o = { rs: fs.readSync, rf: fs.readFileSync };
  let bytes = 0;
  fs.readSync = function (...a) { const r = o.rs.apply(this, a); bytes += r; return r; };
  fs.readFileSync = function (...a) { const r = o.rf.apply(this, a); bytes += r.length; return r; };
  try { return { value: fn(), bytes: () => bytes }; } finally { fs.readSync = o.rs; fs.readFileSync = o.rf; }
}
const pasted = h => h.log.commands.some(c => c.id === 'editor.action.clipboardPasteAction');
const CHAT = 'mainThreadWebview-claudeVSCodePanel';

(async () => {
  // ================= B5: aggregate bounds =================
  await t('B5', async () => {
    const base = path.join(tmp, 'b5'); const projects = path.join(base, 'projects'), dir = path.join(projects, 'p1');
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const filler = 'x'.repeat(3900);
    const bigChat = (name, mb, first, title, mtime, startTs) => {
      const f = path.join(dir, name + '.jsonl'); const out = [JSON.stringify({ type: 'custom-title', customTitle: title })];
      let bytes = 0, k = 0;
      while (bytes < mb * MiB) { const a = JSON.stringify(k === 0 ? U((startTs || mtime - 3000000) + k * 10, first) : U(mtime - 3000000 + k * 10, 'p' + k)), b = JSON.stringify(A(mtime - 3000000 + k * 10 + 5, filler)); out.push(a, b); bytes += a.length + b.length + 2; k++; }
      fs.writeFileSync(f, out.join('\n') + '\n'); fs.utimesSync(f, new Date(mtime), new Date(mtime)); return f;
    };
    // 1. distinctChats does not parse whole transcripts to tell chats apart
    const one = bigChat('one', 30, 'start', 'Same', now - 5 * MIN), two = bigChat('two', 30, 'start', 'Same', now - 6 * MIN);
    const dc = countReads(() => state.distinctChats([{ file: one, mtime: now }, { file: two, mtime: now - 1 }], projects));
    ok('B5 telling chats apart reads at most 3 MiB for two 30 MiB chats', dc.bytes() <= 3 * MiB && dc.value.length === 2, dc.bytes());
    // 2. a /clear chain shares one byte budget
    const c1 = bigChat('c1', 20, 'start of window', 'Win', now - 100 * MIN);
    const mkc = (name, mtime, prevMtime) => bigChat(name, 20, '<command-name>/clear</command-name>', 'Win', mtime, prevMtime + 10000);
    const c2 = mkc('c2', now - 70 * MIN, now - 100 * MIN), c3 = mkc('c3', now - 40 * MIN, now - 70 * MIN), c4 = mkc('c4', now - 10 * MIN, now - 40 * MIN);
    const sr = countReads(() => rail.sitting(c4, { root: projects }));
    ok('B5 a chain of four 20 MiB cleared chats reads at most the configured 32 MiB in all', rail.CHAIN_BUDGET === 32 * MiB && sr.bytes() <= rail.CHAIN_BUDGET, sr.bytes() / MiB);
    ok('B5 the chain still joins at least one earlier part', sr.value.files.length >= 2, sr.value.files.length);
    ok('B5 and still gives the newest chat', sr.value.prompts.length > 0 && sr.value.files[sr.value.files.length - 1] === c4);
    // 3. waiting scan: the byte budget is hard (checked before each read), head reads count, file count is capped
    const wd = path.join(base, 'wprojects', 'p'); fs.mkdirSync(wd, { recursive: true });
    for (let i = 0; i < 4; i++) { const f = path.join(wd, UUID(i + 100) + '.jsonl'); fs.writeFileSync(f, JSON.stringify(U(now - 9000000, 'q')) + '\n' + ('{"type":"progress","d":"' + 'y'.repeat(900) + '"}\n').repeat(9000)); fs.utimesSync(f, new Date(now - i * MIN), new Date(now - i * MIN)); }
    const sc = new waiting.Scanner({ root: path.join(base, 'wprojects'), now: Date.now, scanBytesMax: 1 * MiB, minIntervalMs: 0 });
    sc.scan(true);
    ok('B5 a scan with a 1 MiB budget reads at most 1 MiB, however large the files', sc.stats.bytes <= 1 * MiB && sc.incomplete >= 1, { bytes: sc.stats.bytes, inc: sc.incomplete });
    const md = path.join(base, 'many', 'p'); fs.mkdirSync(md, { recursive: true });
    for (let i = 0; i < 450; i++) { const f = path.join(md, UUID(1000 + i) + '.jsonl'); fs.writeFileSync(f, JSON.stringify(U(now - 9000000, 'q')) + '\n' + JSON.stringify(A(now - 8999000, 'done.')) + '\n'); }
    const sm = new waiting.Scanner({ root: path.join(base, 'many'), now: Date.now, minIntervalMs: 0 });
    sm.scan(true);
    ok('B5 one scan looks at no more than 400 files and says the rest were not checked', sm.stats.reads <= 400 && sm.incomplete >= 50, { reads: sm.stats.reads, inc: sm.incomplete });
    // 4. render size: total bytes sent to the page are capped, not only the prompt count
    const prompts = Array.from({ length: 300 }, (_, i) => ({ index: i, text: 'p' + i + ' ' + 'w'.repeat(60000), reply: 'r'.repeat(60000), questions: [], segments: [] }));
    const lim = rail.limitPrompts({ prompts, open: [] });
    const size = JSON.stringify(lim.prompts).length;
    ok('B5 300 prompts of 120 KB each: at most 8 MiB is sent and the cut is announced', size <= 8 * MiB && lim.cutPrompts && lim.cutPrompts.total === 300 && lim.cutPrompts.shown === lim.prompts.length && lim.prompts.length < 300, { size, cut: lim.cutPrompts });
    ok('B5 and they are the newest ones, numbered from 0', lim.prompts[lim.prompts.length - 1].text.startsWith('p299 ') && lim.prompts[0].index === 0);
  });

  // B5.1 (found in an independent review): one turn longer than the whole limit is shortened, marked, and counted in bytes.
  await t('B5.1', async () => {
    const base = path.join(tmp, 'b51'); fs.mkdirSync(base, { recursive: true });
    const now = Date.now();
    const f = path.join(base, 'long-turn.jsonl');
    const seg = 'w'.repeat(59990);
    const lines = [JSON.stringify(U(now - 9000000, 'one long turn'))];
    for (let i = 0; i < 160; i++) lines.push(JSON.stringify(A(now - 9000000 + 1000 + i, 'part ' + i + ' ' + seg)));
    lines.push(JSON.stringify({ type: 'assistant', timestamp: iso(now - 8000000), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which one?', header: 'Pick', options: [{ label: 'a' }, { label: 'b' }] }] } }] } }));
    fs.writeFileSync(f, lines.join('\n') + '\n');
    ok('B5.1 the fixture is one prompt of about 9.6 MB', fs.statSync(f).size > 9.5e6);
    const data = rail.parseFile(f);
    const lim = rail.limitPrompts(data);
    const wire = Buffer.byteLength(JSON.stringify(lim.prompts)) + Buffer.byteLength(JSON.stringify(lim.open));
    ok('B5.1 one long turn: prompts and questions together are at most 8 MiB', wire <= rail.MAX_PROMPT_BYTES, wire);
    const p0 = lim.prompts[0], last = p0 && p0.segments[p0.segments.length - 1];
    ok('B5.1 the turn is marked as shortened, in the text the view draws', !!(p0 && p0.shortened && last && last.type === 'text' && /shortened/i.test(last.text)), last && last.text);
    ok('B5.1 the start of the turn is kept, in order', p0.segments[0].text.startsWith('part 0 ') && p0.segments.length > 10, p0 && p0.segments.length);
    ok('B5.1 questions and their open copies stay consistent after the cut', lim.prompts[0].questions.some(q => q.question === 'Which one?') === lim.prompts[0].segments.some(sg => sg.type === 'ask') && lim.open.every(o => lim.prompts[0].questions[o.qi] && lim.prompts[0].questions[o.qi].question === o.question));
    // bytes, not characters: 3-byte text, a small limit
    const cjk = Array.from({ length: 4 }, (_, i) => ({ index: i, text: 'p' + i, reply: '', questions: [], segments: [{ type: 'text', text: '漢'.repeat(30000) }] }));
    const lc = rail.limitPrompts({ prompts: cjk, open: [] }, 800, 200000);
    const cb = Buffer.byteLength(JSON.stringify(lc.prompts)) + Buffer.byteLength(JSON.stringify(lc.open));
    ok('B5.1 multi-byte text is counted in bytes: 4 prompts of 90 KB with a 200 KB limit', cb <= 200000 && lc.prompts.length < 4 && lc.cutPrompts && lc.cutPrompts.total === 4, { cb, n: lc.prompts.length });
    // separately serialized question data counts too: open[] repeats every open question
    const qs = Array.from({ length: 3 }, (_, i) => ({ index: i, text: 'p' + i, reply: '', questions: [{ source: 'prose', question: 'q'.repeat(60000) + '?', header: '', options: [], answer: null, answeredAt: null }], segments: [] }));
    const open = qs.map(p => ({ promptIndex: p.index, qi: 0, ...p.questions[0] }));
    const lq = rail.limitPrompts({ prompts: qs, open }, 800, 250000);
    const qb = Buffer.byteLength(JSON.stringify(lq.prompts)) + Buffer.byteLength(JSON.stringify(lq.open));
    ok('B5.1 open-question copies count toward the limit', qb <= 250000, qb);
  });

  // B5.2: every title-head read is checked against the shared budget first, and charged.
  await t('B5.2', async () => {
    const base = path.join(tmp, 'b52'); const projects = path.join(base, 'projects'), dir = path.join(projects, 'p1');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'big.jsonl'), now = Date.now();
    const out = [JSON.stringify({ type: 'custom-title', customTitle: 'Report' })]; let bytes = 0, k = 0;
    while (bytes < 36 * MiB) { const a = JSON.stringify(U(now - 3000000 + k * 10, 'p' + k)), b = JSON.stringify(A(now - 3000000 + k * 10 + 5, 'x'.repeat(3900))); out.push(a, b); bytes += a.length + b.length + 2; k++; }
    fs.writeFileSync(f, out.join('\n') + '\n');
    const b1 = { left: 24 * MiB };
    const pf = countReads(() => rail.parseFile(f, { root: projects, budget: b1 }));
    ok('B5.2 parseFile with 24 MiB of budget left reads at most 24 MiB in all', pf.bytes() <= 24 * MiB && b1.left >= 0, pf.bytes() / MiB);
    const b2 = { left: 300 * 1024 };
    const st = countReads(() => rail.sessionTitles(f, projects, b2));
    ok('B5.2 a title lookup with 300 KiB left reads at most 300 KiB', st.bytes() <= 300 * 1024 && b2.left >= 0, st.bytes());
    const b3 = { left: 4 * MiB };
    const st3 = countReads(() => rail.sessionTitles(f, projects, b3));
    ok('B5.2 with enough budget the title in the head is still found', st3.value.has('Report') && st3.bytes() <= 4 * MiB, [...st3.value]);
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
