// A question phrase is found when the last text line wraps it in quotes or markdown marks.
'use strict';
const { PhraseSet } = require('../lib/api');
const W = require('../lib/waiting');

let passed = 0, failed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.log('FAIL: ' + what); } };

// phrases through quotes and markdown
{
  const ps = new PhraseSet(); ps.add(['say yes']);
  const t = l => W.lastQuestionLine(l, ps) !== null;
  ok(t('Say "yes, add the label" and I will add it.'), 'double-quoted phrase matches');
  ok(t('Say \u201Cyes, add the label\u201D and I will add it.'), 'curly-quoted phrase matches');
  ok(t('**Say yes** to go on.'), 'bold phrase matches');
  ok(t('Say `yes` to go on.'), 'phrase with a code mark inside matches');
  ok(!t('saying yesterday'), 'whole-word rule still holds');
  ok(t("Don't say yes yet"), 'an apostrophe inside a word stays');
  ok(!t('Say yes to go on.\n\nAll finished.'), 'only the last text line counts');
  ok(W.lastQuestionLine('Ready?', ps) === 'Ready?', 'the ? rule is unchanged');
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
