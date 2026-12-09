// Ribbon parser suite. Run: node tests/test-rail.js
// Arms map to the row's pass criteria; two mutants are red controls (each must LOAD, pass the
// sanity arm, and fail exactly its target arm).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC = path.join(__dirname, '..', 'lib', 'rail.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rail-test-'));
let pass = 0, fail = 0;
const ok = (name, cond, info) => { (cond ? pass++ : fail++); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

// ---- fixtures -------------------------------------------------------------------------------
let t = Date.parse('2026-10-08T10:00:00Z');
const ts = () => new Date(t += 1000).toISOString();
const user = text => ({ type: 'user', timestamp: ts(), message: { role: 'user', content: text } });
const asst = (text, extra = []) => ({ type: 'assistant', timestamp: ts(), message: { role: 'assistant', content: [...(text ? [{ type: 'text', text }] : []), ...extra] } });
const ask = (id, q, opts) => ({ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question: q, header: 'h', options: opts.map(l => ({ label: l })) }] } });
const answer = (id, q, a) => ({ type: 'user', timestamp: ts(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: `answered "${q}"="${a}"` }] }, toolUseResult: { answers: { [q]: a } } });
const queued = (text, kind) => ({ type: 'attachment', timestamp: ts(), attachment: { type: 'queued_command', prompt: text, origin: { kind } } });
const write = (name, recs) => { const f = path.join(tmp, name + '.jsonl'); fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n') + '\n'); return f; };

const fxMixed = write('mixed', [
  user('<command-name>/start</command-name> <command-args></command-args>'),
  { ...user('Base directory for this skill: x'), isMeta: true },
  asst('Ready.'),
  user('Build the rail please'),
  asst('', [ask('t1', 'Which order?', ['Rail first', 'Ledger first'])]),
  answer('t1', 'Which order?', 'Rail first'),
  queued('<task-notification><task-id>x</task-id></task-notification>', 'task'),
  queued('also add a filter', 'human'),
  queued([{ type: 'text', text: 'and show my own messages' }], 'human'),
  asst('Building it now.'),
  user('<task-notification>agent done</task-notification>'),
  { ...user('sidechain prompt'), isSidechain: true },
  user('Ship it?'),
  asst('', [ask('t2', 'Install the vsix now?', ['Yes', 'Later'])]),
]);
const fxProseOpen = write('prose', [user('status?'), asst('Done.\nShould I start the ledger next?')]);
const fxNoQ = write('noq', [user('hello'), asst('Hi. Nothing pending.'), user('thanks'), asst('Ok.')]);
const fxEmpty = write('empty', []);

// ---- arms -------------------------------------------------------------------------------------
function arms(rail, label) {
  const r = rail.parseFile(fxMixed);
  const texts = r.prompts.map(p => p.text);
  const sanity = r.prompts.length >= 3 && texts.includes('Build the rail please');
  const res = {
    sanity,
    commandsKept: texts[0] === '/start',
    harnessTextDropped: !texts.some(x => /Base directory|task-notification|sidechain/.test(x)),
    midTurnKept: texts.includes('also add a filter'),
    // CLI 2.1.280 stores a mid-turn prompt as an array of text blocks .
    midTurnArrayKept: texts.includes('and show my own messages'),
    askAnswered: r.prompts.flatMap(p => p.questions).some(q => q.question === 'Which order?' && q.answer === 'Rail first'),
    askOpenPinned: r.open.length === 1 && r.open[0].question === 'Install the vsix now?',
    replyFirstLine: r.prompts.find(p => p.text === 'Build the rail please').replyFirstLine === 'Building it now.',
    proseOpen: rail.parseFile(fxProseOpen).prompts.flatMap(p => p.questions).filter(q => q.answer == null).map(q => q.question).join() === 'Should I start the ledger next?',
  };
  return res;
}

const rail = require(SRC);
const a = arms(rail);
for (const [k, v] of Object.entries(a)) ok(`fixture: ${k}`, v);

// Negative control: 0 questions -> empty pin area, no crash; empty file -> 0 prompts.
const nq = rail.parseFile(fxNoQ);
ok('negative control: 0-question transcript has 0 open, 2 prompts', nq.open.length === 0 && nq.prompts.length === 2);
let emptyOk = false; try { const e = rail.parseFile(fxEmpty); emptyOk = e.prompts.length === 0 && e.open.length === 0; } catch { /* crash = fail */ }
ok('negative control: empty transcript does not crash', emptyOk);

// Criterion 3: refresh <= 2 s on a 2 MB transcript (synthetic, padded with tool traffic).
const big = [];
const pad = 'x'.repeat(1800);
let n = 0;
while (JSON.stringify(big).length < 2.1e6) {
  big.push(user('prompt ' + n), asst('reply ' + n + '\nmore'), { type: 'user', timestamp: ts(), message: { content: [{ type: 'tool_result', tool_use_id: 'z' + n, content: pad }] } });
  n++;
}
const fxBig = write('big', big);
const t0 = Date.now(); const bigR = rail.parseFile(fxBig); const ms = Date.now() - t0;
ok('criterion 3: 2 MB transcript parses in <= 2000 ms', ms <= 2000 && bigR.prompts.length === n, `${(fs.statSync(fxBig).size / 1e6).toFixed(2)} MB, ${ms} ms, ${bigR.prompts.length} prompts`);

// ---- red controls (mutants) ---------------------------------------------------------------
function mutant(name, find, repl, target) {
  const src = fs.readFileSync(SRC, 'utf8');
  const mut = src.replace(find, repl).replace("require('./details')", 'require(' + JSON.stringify(path.join(__dirname, '..', 'lib', 'details.js')) + ')').replace("require('./safefs')", 'require(' + JSON.stringify(path.join(__dirname, '..', 'lib', 'safefs.js')) + ')');
  if (mut === src) return ok(`red control ${name}: mutation applied`, false, 'pattern not found');
  const f = path.join(tmp, `rail-${name}.js`);
  fs.writeFileSync(f, mut);
  let m; try { m = require(f); } catch (e) { return ok(`red control ${name}: mutant loads`, false, e.message); }
  const r = arms(m);
  ok(`red control ${name}: mutant loads and passes sanity`, r.sanity);
  ok(`red control ${name}: target arm '${target}' goes RED`, r[target] === false);
  const others = Object.entries(r).filter(([k, v]) => k !== target && !v).map(([k]) => k);
  ok(`red control ${name}: differs in exactly one arm`, others.length === 0, others.join(',') || 'only target red');
}
mutant('string-only', "const ptext = textOf(a.prompt).trim();", "const ptext = (typeof a.prompt === 'string' ? a.prompt : '').trim();", 'midTurnArrayKept');
mutant('no-open', 'if (q.answer == null) open.push', 'if (false) open.push', 'askOpenPinned');

// ---- join across /clear: renamed window joins; a fresh same-named window does not ----------
{
  const jd = path.join(tmp, 'join'); fs.mkdirSync(jd);
  const title = tt => ({ type: 'custom-title', customTitle: tt });
  const put = (n, recs, mtimeIso) => { const f = path.join(jd, n + '.jsonl'); fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n')); const s = new Date(mtimeIso); fs.utimesSync(f, s, s); return f; };
  const at = iso => ({ type: 'user', timestamp: iso });
  put('old', [title('Window A'), { ...at('2026-10-08T10:00:00Z'), message: { content: 'first window prompt' } }, { type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } }], '2026-10-08T10:30:00Z');
  const cleared = put('new', [title('Window A'), { ...at('2026-10-08T10:30:10Z'), message: { content: '<command-name>/clear</command-name>' } },
    { ...at('2026-10-08T10:31:00Z'), message: { content: 'after clear' } }, title('Window A renamed')], '2026-10-08T10:40:00Z');
  const fresh = put('fresh', [title('Window A'), { ...at('2026-10-08T10:30:20Z'), message: { content: 'brand new window' } }], '2026-10-08T10:41:00Z');
  const j = rail.sitting(cleared);
  ok('join: cleared + renamed window joins its earlier file', j.files.length === 2 && j.prompts[0].text === 'first window prompt', `${j.files.length} files`);
  const nf = rail.sitting(fresh);
  ok('join negative control: fresh window with the same name stays alone', nf.files.length === 1, `${nf.files.length} files`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
