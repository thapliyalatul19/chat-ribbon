// The Waiting on you bar gets each add-on row's source and its Drop / Keep flags; the decision file's rows get none of them.
'use strict';
const decisionfile = require('../lib/decisionfile');
const { DecisionHub } = require('../lib/api');

const failed = [];
const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed.push(name); };

const hub = new DecisionHub({ minGapMs: 0 });
hub.setBuiltin({ label: 'Decision file', list: () => [{ id: 'f1', state: 'open', question: 'File question?', options: [], asked_at: '2026-01-01T00:00:00Z' }] });
hub.add({ id: 'extra', label: 'Extra', list: () => [{ id: 'r1', state: 'open', question: 'Add-on question?', options: ['Yes'], asked_at: '2026-01-02T00:00:00Z' }],
  answer: () => ({ ok: true }), drop: () => {} }, fn => ({ dispose: fn }));
hub.poll(null, true);

const bar = decisionfile.buildBar(hub.openRows(), Date.parse('2026-01-03T00:00:00Z'), true);
const fileRow = bar.waiting.find(w => w.id === 'f1');
const addRow = bar.waiting.find(w => w.id !== 'f1');
check('the bar lists both rows', bar.waiting.length === 2 && !!fileRow && !!addRow);
check('the add-on row carries its source id', !!addRow && addRow.source === 'extra');
check('the add-on row carries canDrop true and canKeep false', !!addRow && addRow.canDrop === true && addRow.canKeep === false);
check('the file row carries no source and no Drop / Keep flags', !!fileRow && !('source' in fileRow) && !('canDrop' in fileRow) && !('canKeep' in fileRow));

const flipped = { waiting: bar.waiting.map(w => (w === addRow ? { ...w, canKeep: true } : w)), unrecorded: [] };
check('the bar signature changes when a Drop / Keep flag changes', decisionfile.signature(bar) !== decisionfile.signature(flipped));

hub.dispose();
console.log(`bar fields: ${5 - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
