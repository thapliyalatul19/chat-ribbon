// A turn keeps every text
// and every question IN ORDER. Red control: a mutant that drops the text segments goes red.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const ts = s => `2026-10-09T03:00:${String(s).padStart(2, '0')}Z`;
const U = (t, s) => JSON.stringify({ type: 'user', timestamp: ts(s), message: { role: 'user', content: t } });
const A = (t, s) => JSON.stringify({ type: 'assistant', timestamp: ts(s), message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const ASK = (id, s) => JSON.stringify({ type: 'assistant', timestamp: ts(s), message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'AskUserQuestion',
  input: { questions: [{ question: 'Build it now?', header: 'Build', options: [{ label: 'Yes' }, { label: 'No' }] }] } }] } });
const ANS = (id, s) => JSON.stringify({ type: 'user', timestamp: ts(s), toolUseResult: { answers: { 'Build it now?': 'Yes' } },
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'Yes' }] } });
const lines = [U('fix the panel', 1), A('First I looked at the parser.', 2), A('Here is the plan.', 3), ASK('t1', 4), ANS('t1', 5), A('Built and shipped.', 6)];

function check(railPath, label) {
  delete require.cache[require.resolve(railPath)];
  const rail = require(railPath);
  const r = rail.parseLines(lines);
  const p = r.prompts[0];
  const shape = (p.segments || []).map(s => s.type === 'text' ? 'T:' + s.text.split(' ')[0] : 'Q').join(',');
  return { p, shape, r };
}

const SRC = path.join(__dirname, '..', 'lib', 'rail.js');
const { p, shape, r } = check(SRC);
ok('turn keeps every text and the question in order', shape === 'T:First,T:Here,Q,T:Built', shape);
ok('the question segment points at the answered question', p.questions[p.segments[2].q].answer === 'Yes');
ok('reply is still the final text (copy/search unchanged)', p.reply === 'Built and shipped.');
ok('answered question is not pinned', r.open.length === 0);

// Red control: drop text segments -> the order arm must fail.
const mut = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'seg-')), 'rail.js');
const src = fs.readFileSync(SRC, 'utf8');
const target = "if (t) cur.segments.push({ type: 'text', text: t, line: lineNo });";
ok('mutant target present (mutant can load and differ)', src.includes(target));
fs.writeFileSync(mut, src.replace(target, ''));
const m = check(mut);
ok('red control: without text segments the order arm goes red', m.shape !== 'T:First,T:Here,Q,T:Built' && m.shape === 'Q', m.shape);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
