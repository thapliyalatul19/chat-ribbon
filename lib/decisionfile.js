// Decision file: a JSON Lines file of questions waiting for your answer. Format: docs/decision-file-format.md.
// One line = one record about a decision id. Later lines about the same id are merged over earlier ones, so a
// file only ever grows by appending. A line that is not valid JSON, or has no id, is skipped.
// This module only reads and appends that one file. No network, no other file.
'use strict';
const fs = require('fs');
const safefs = require('./safefs');

const STATES = ['open', 'answered', 'acted'];
const MAX_TEXT = 12000;

// Text of a field. Only strings, numbers and booleans become text; an object (or anything else) is empty, never a thrown error.
const str = v => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

// An option is a string or { key, label, recommended }. Always returned as { key, label, recommended }.
function normOptions(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach((o, i) => {
    if (typeof o === 'string' && o.trim()) out.push({ key: o.trim(), label: o.trim(), recommended: false });
    else if (o && typeof o === 'object' && (o.label || o.key)) {
      const label = str(o.label || o.key).trim(), key = str(o.key || o.label).trim();
      if (label) out.push({ key, label, recommended: o.recommended === true });
    }
  });
  return out;
}

// Parse the file text into one merged record per id, in the order each id first appeared.
function parse(text) {
  const byId = new Map();
  for (const line of String(text || '').split('\n')) {
    const s = line.trim();
    if (!s || s[0] !== '{') continue;
    let o; try { o = JSON.parse(s); } catch { continue; }
    if (!o || typeof o !== 'object' || Array.isArray(o) || str(o.id).trim() === '') continue;
    const id = str(o.id).trim();
    const prev = byId.get(id) || { id, state: 'open', question: '', asker: '', asked_at: null, blocks: '', options: [], answer: null, answered_at: null, acted_at: null };
    const r = { ...prev };
    for (const k of ['question', 'asker', 'blocks', 'note']) if (o[k] != null) r[k] = str(o[k]);
    for (const k of ['asked_at', 'answered_at', 'acted_at']) if (o[k] != null) r[k] = Number.isNaN(Date.parse(o[k])) ? r[k] : str(o[k]);
    if (o.options != null) r.options = normOptions(o.options);
    if (o.answer != null) r.answer = str(o.answer);
    if (o.answered_by != null) r.answered_by = str(o.answered_by);
    // A "read" line is written by whoever consumes the answer: {"id":..,"state":"read","by":..,"at":..}. It never changes the state.
    if (o.state === 'read') {
      if (o.by != null) r.read_by = str(o.by);
      if (o.at != null && !Number.isNaN(Date.parse(o.at))) r.read_at = str(o.at);
    } else if (STATES.includes(o.state)) r.state = o.state;
    byId.set(id, r);
  }
  return [...byId.values()];
}

// The file's last 8 MiB are read (older lines of a longer file are not): { error, records, missing, truncated }.
// An unchanged file (same size and time) is not read again: the last parse is handed back.
let cached = null;
// The decision file is the one file the user names. A link they made on purpose is followed; what it leads to must be a regular file.
const target = f => safefs.realOrNull(f) || f;
function readFile(file0) {
  if (!file0) return { error: null, records: [], missing: true, truncated: null };
  const file = target(file0);
  try {
    const st = fs.statSync(file);
    const sig = file + '|' + st.size + '|' + st.mtimeMs;
    if (cached && cached.sig === sig) return cached.value;
    if (!st.isFile()) return { error: 'the decision file is not a regular file', records: [], missing: false, truncated: null };
    const r = safefs.readTail(file, { maxBytes: safefs.LIMITS.DECISION });
    const value = { error: null, records: parse(r.text), missing: false, truncated: r.truncated ? { size: r.size, read: r.read } : null };
    cached = { sig, value };
    return value;
  } catch (e) {
    if (e && e.code === 'ENOENT') return { error: null, records: [], missing: true, truncated: null };
    return { error: String(e && e.message || e), records: [], missing: false, truncated: null };
  }
}

const byAsked = (a, b) => (Date.parse(a.asked_at || 0) || 0) - (Date.parse(b.asked_at || 0) || 0);

// Records still waiting, oldest first. A record with no question text is not shown.
const openList = records => records.filter(r => r.state === 'open' && r.question.trim()).sort(byAsked);
const doneList = records => records.filter(r => r.state !== 'open' && r.question.trim()).sort((a, b) => byAsked(b, a));

function ageText(iso, now) {
  const t = Date.parse(iso || '');
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.floor((now - t) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min';
  if (min < 2880) return Math.round(min / 60) + ' h';
  return Math.round(min / 1440) + ' d';
}

// What the rail's "Waiting on you" bar draws: every open record (there is no per-session split).
// ordered = the records are already the open rows in the order to show (grouped by source); they are not sorted again.
function buildBar(records, now, ordered) {
  const waiting = (ordered ? records : openList(records)).map(r => ({
    id: r.id, question: r.question.slice(0, MAX_TEXT), blocks: r.blocks || '', asker: r.asker || '',
    ageText: ageText(r.asked_at, now), options: r.options,
    // An add-on row also names its source and whether that source can drop or keep it (the file's rows have none of these).
    ...(r.source ? { source: r.source, canDrop: r.canDrop === true, canKeep: r.canKeep === true } : {}),
  }));
  return { waiting, unrecorded: [] };
}

// The line signature the rail compares so an unchanged file posts nothing new.
function signature(bar) {
  return bar ? JSON.stringify(bar.waiting.map(w => [w.id, w.ageText, w.question, w.blocks, w.asker, (w.options || []).map(o => [o.key, o.label, o.recommended]), w.source || '', !!w.canDrop, !!w.canKeep])) : '';
}

// Append an answer. Re-reads the file first: only a record that is still open can be answered, so two
// panels (or a panel and another writer) cannot both answer the same question. The file is only appended to.
// `text` is an option key (its label is stored) or free text. Returns { saved, message }.
function answer(file0, id, text, now = new Date()) {
  const file = file0 ? target(file0) : file0;
  const a = str(text).trim();
  if (!file) return { saved: false, message: 'No decision file is set (setting chatRibbon.decisionFile).' };
  if (!a) return { saved: false, message: 'The answer is empty.' };
  if (a.length > MAX_TEXT) return { saved: false, message: `The answer is longer than ${MAX_TEXT} characters.` };
  const cur = readFile(file);
  if (cur.error) return { saved: false, message: 'Could not read the decision file: ' + cur.error };
  const rec = cur.records.find(r => r.id === id);
  if (!rec) return { saved: false, message: 'That question is no longer in the file.' };
  if (rec.state !== 'open') return { saved: false, message: `Already ${rec.state}: ${rec.answer || '(no answer text)'}` };
  const opt = rec.options.find(o => o.key === a);
  const line = JSON.stringify({ id, state: 'answered', answer: opt ? opt.label : a, answered_at: now.toISOString(), answered_by: 'chat-ribbon' });
  try {
    let lead = '';
    try { const st = fs.statSync(file); if (st.size) { const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(1); fs.readSync(fd, b, 0, 1, st.size - 1); fs.closeSync(fd); if (b[0] !== 10) lead = '\n'; } } catch { /* no file yet */ }
    fs.appendFileSync(file, lead + line + '\n');
  } catch (e) { return { saved: false, message: 'Could not write the decision file: ' + (e && e.message || e) }; }
  return { saved: true, message: 'Recorded in the decision file.' };
}

module.exports = { parse, readFile, openList, doneList, buildBar, signature, answer, ageText, normOptions };
