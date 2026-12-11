// Public add-on API, version 1 (docs/API.md): decision sources, question phrases and three events.
// This module needs no vscode import: the caller passes an EventEmitter class (and, optionally, a Disposable class).
// Source rows are copied and size-capped here; a source that throws, rejects or is slow shows no rows and never stops the others.
'use strict';
const decisionfile = require('./decisionfile');

const ID_RULE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FILE_ID = 'file';
const MAX_TEXT = 12000, MAX_ROWS = 500, MAX_SCAN = 5000, MAX_ROW_ID = 200, MAX_LABEL = 60;
const MAX_PHRASES = 200, MAX_PHRASE = 80;
const STATES = ['open', 'answered', 'acted'];
const PAGE_PREFIX = '\u0000src\u0000';      // add-on rows are keyed by (source id, row id); the page gets one string

// Used when the caller gives no EventEmitter (a plain test stand-in).
class SimpleEmitter {
  constructor() { this.l = []; this.event = (fn, thisArg, store) => { const e = { fn, thisArg }; this.l.push(e); const d = { dispose: () => { const i = this.l.indexOf(e); if (i >= 0) this.l.splice(i, 1); } }; if (Array.isArray(store)) store.push(d); return d; }; }
  fire(x) { for (const e of this.l.slice()) e.fn.call(e.thisArg, x); }
  dispose() { this.l = []; }
}

const str = v => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const clip = (v, n) => str(v).slice(0, n);
const isThen = v => !!v && typeof v.then === 'function';
const msgOf = e => String(e && e.message || e).slice(0, 200);

// One DecisionRow of an add-on as one record of the decision file (same fields as decisionfile.parse makes). null = skipped.
function cleanRow(r) {
  if (!r || typeof r !== 'object') return null;
  const id = str(r.id).trim();
  if (!id || id.length > MAX_ROW_ID) return null;
  if (!STATES.includes(r.state)) return null;
  const date = v => (v != null && !Number.isNaN(Date.parse(v)) ? clip(v, 64) : null);
  const out = {
    id, state: r.state, question: clip(r.question, MAX_TEXT), asker: clip(r.asker, MAX_TEXT), asked_at: date(r.asked_at),
    blocks: clip(r.blocks, MAX_TEXT), options: decisionfile.normOptions(r.options).slice(0, 200).map(o => ({ key: clip(o.key, MAX_TEXT), label: clip(o.label, MAX_TEXT), recommended: o.recommended })),
    answer: r.answer == null ? null : clip(r.answer, MAX_TEXT), answered_at: date(r.answered_at), acted_at: null,
  };
  for (const k of ['note', 'answered_by', 'read_by']) if (r[k] != null) out[k] = clip(r[k], MAX_TEXT);
  if (date(r.read_at)) out.read_at = date(r.read_at);
  if (typeof r.chat === 'string' && r.chat) out.chat = clip(r.chat, MAX_ROW_ID);
  const st = cleanStep(r.step);
  if (r.kind === 'step' && st) { out.kind = 'step'; out.step = st; }
  else if (r.kind === 'question') out.kind = 'question';
  return out;
}

// The step of a kind:'step' row: text fields are size-capped; a step without a title or a file is no step.
function cleanStep(s) {
  if (!s || typeof s !== 'object') return null;
  const title = clip(s.title, 300).trim(), file = clip(s.file, 1000).trim();
  if (!title || !file) return null;
  const out = { title, why: clip(s.why, MAX_TEXT), file, sha256: clip(s.sha256, 128), elevated: s.elevated === true };
  if (s.onScreen != null && str(s.onScreen)) out.onScreen = clip(s.onScreen, 1000);
  if (s.expectedLastLine != null && str(s.expectedLastLine)) out.expectedLastLine = clip(s.expectedLastLine, 500);
  return out;
}

// Rows kept from one list() answer: every open row first (up to MAX_ROWS), then the newest closed rows (by answered_at) to fill the rest.
function capRows(rows) {
  const clean = rows.slice(0, MAX_SCAN).map(cleanRow).filter(Boolean);
  if (clean.length <= MAX_ROWS) return clean;
  const open = clean.filter(r => r.state === 'open').slice(0, MAX_ROWS);
  const closed = clean.filter(r => r.state !== 'open').sort((a, b) => (Date.parse(b.answered_at || 0) || 0) - (Date.parse(a.answered_at || 0) || 0)).slice(0, MAX_ROWS - open.length);
  const keep = new Set([...open, ...closed]);
  return clean.filter(r => keep.has(r));
}

const askedMs = r => Date.parse(r.asked_at || 0) || 0;

class DecisionHub {
  // o: { log(line), onChange(), timeoutMs=5000, minGapMs=2000, now=Date.now, setTimer, clearTimer }
  constructor(o = {}) {
    this.o = { timeoutMs: 5000, minGapMs: 2000, now: Date.now, log() {}, onChange() {}, ...o };
    this.src = new Map();   // id -> { s, label, builtin, rows, last, inflight, timer, subs, logAt }
  }

  // The decisions file: built in, never throttled, rows already normalised by lib/decisionfile.js.
  setBuiltin(s) {
    this.src.set(FILE_ID, { s, label: clip(s.label, MAX_LABEL), builtin: true, rows: [], last: 0, inflight: null, timer: null, subs: [], logAt: 0 });
  }

  has() { return this.src.size > (this.src.has(FILE_ID) ? 1 : 0); }

  add(source, makeDisposable) {
    if (!source || typeof source !== 'object') throw new Error('registerDecisionSource: the source must be an object.');
    const id = source.id;
    if (typeof id !== 'string' || !ID_RULE.test(id)) throw new Error('registerDecisionSource: id must match /^[a-z0-9][a-z0-9-]{0,39}$/ (lower-case letters, digits and dashes, 1-40 characters).');
    if (id === FILE_ID) throw new Error("registerDecisionSource: the id 'file' is taken by the built-in decisions file source.");
    if (this.src.has(id)) throw new Error(`registerDecisionSource: a source with the id '${id}' is already registered.`);
    if (typeof source.label !== 'string' || !source.label.trim()) throw new Error('registerDecisionSource: label must be a non-empty string.');
    if (typeof source.list !== 'function') throw new Error('registerDecisionSource: list must be a function.');
    if (typeof source.answer !== 'function') throw new Error('registerDecisionSource: answer must be a function.');
    const e = { s: source, label: clip(source.label.trim(), MAX_LABEL), builtin: false, rows: [], last: 0, inflight: null, timer: null, subs: [], logAt: 0 };
    this.src.set(id, e);
    if (typeof source.onDidChange === 'function') {
      try { const d = source.onDidChange(() => this.poll(id, false, true)); if (d && typeof d.dispose === 'function') e.subs.push(d); } catch (err) { this.warn(e, id, 'onDidChange failed: ' + msgOf(err)); }
    }
    this.poll(id, false, true);
    let gone = false;
    return makeDisposable(() => {
      if (gone) return; gone = true;
      if (this.src.get(id) === e) this.src.delete(id);
      clearTimeout(e.timer); e.gen = (e.gen || 0) + 1;
      e.subs.forEach(d => { try { d.dispose(); } catch { /* already gone */ } });
      this.o.onChange();
    });
  }

  warn(e, id, text) {
    const now = this.o.now();
    if (e.logAt && now - e.logAt < 60000) return;        // one line a minute per source
    e.logAt = now;
    this.o.log(`decision source '${id}': ${text}`);
  }

  // Ask every source (or one) for its rows. At most one list() per minGapMs per source; a source asked too early is asked again when the gap is over.
  // notify = nobody reads the rows right after this call, so a change must reach the views through onChange.
  poll(only, force, notify) {
    for (const [id, e] of this.src) {
      if (only && id !== only) continue;
      this.pollOne(id, e, force, notify);
    }
  }

  pollOne(id, e, force, notify) {
    if (notify) e.notify = true;
    if (e.inflight) { e.again = true; return; }
    const now = this.o.now();
    if (!e.builtin && !force && e.last && now - e.last < this.o.minGapMs) {
      if (!e.timer) { e.timer = setTimeout(() => { e.timer = null; if (this.src.get(id) === e) this.pollOne(id, e, false, true); }, this.o.minGapMs - (now - e.last) + 5); if (e.timer.unref) e.timer.unref(); }
      return;
    }
    e.last = now;
    const gen = e.gen = (e.gen || 0) + 1;
    let res;
    try { res = e.s.list(); } catch (err) { return this.settle(id, e, gen, null, err); }
    if (!isThen(res)) return this.settle(id, e, gen, res);
    const mine = e.inflight = {};
    let timer;
    const slow = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('list() took longer than ' + (this.o.timeoutMs / 1000) + ' s')), this.o.timeoutMs); if (timer.unref) timer.unref(); });
    Promise.race([Promise.resolve(res), slow]).then(
      rows => { clearTimeout(timer); if (e.inflight === mine) e.inflight = null; this.settle(id, e, gen, rows, null, true); },
      err => { clearTimeout(timer); if (e.inflight === mine) e.inflight = null; this.settle(id, e, gen, null, err, true); });
  }

  settle(id, e, gen, rows, err, late) {
    const before = JSON.stringify(e.rows);
    let list = [];
    if (e.gen !== gen || this.src.get(id) !== e) return;      // disposed, or a newer round started
    if (err) this.warn(e, id, 'list() failed: ' + msgOf(err));
    else if (!Array.isArray(rows)) this.warn(e, id, 'list() did not return an array');
    else if (e.builtin) list = rows;
    else list = capRows(rows);
    e.rows = list;
    const changed = before !== JSON.stringify(list);
    const tell = (late || e.notify) && changed;
    e.notify = false;
    if (tell) this.o.onChange();
    if (e.again) { e.again = false; this.pollOne(id, e); }
  }

  // The page's id of a row: the decisions file's rows keep their own id; an add-on's rows are keyed by (source id, row id).
  pageId(sid, rid) { return sid === FILE_ID ? rid : PAGE_PREFIX + sid + '\u0000' + rid; }
  parsePageId(pid) {
    if (typeof pid !== 'string' || !pid.startsWith(PAGE_PREFIX)) return null;
    const rest = pid.slice(PAGE_PREFIX.length), i = rest.indexOf('\u0000');
    if (i <= 0) return null;
    return { sid: rest.slice(0, i), rid: rest.slice(i + 1) };
  }

  // Open rows of every source: grouped by label (the group with the oldest question first), oldest first inside a group.
  // Add-on rows carry the page id, the label (also in front of the asker, so the page tells sources apart) and Drop/Keep flags.
  openRows() {
    const out = [], groupOf = new Map();
    for (const [sid, e] of this.src) {
      for (const r of e.rows) {
        if (r.state !== 'open' || !str(r.question).trim()) continue;
        if (e.builtin) { if (!str(r.id).startsWith('\u0000')) { out.push(r); groupOf.set(r, e.label); } continue; }
        const row = { ...r, id: this.pageId(sid, r.id), rid: r.id, source: sid, asker: r.asker ? e.label + ' · ' + r.asker : e.label,
          canDrop: typeof e.s.drop === 'function', canKeep: typeof e.s.keep === 'function' };
        if (r.kind === 'step') { row.canRun = typeof e.s.run === 'function'; row.canSkip = typeof e.s.skip === 'function'; }
        out.push(row); groupOf.set(row, e.label);
      }
    }
    const oldest = new Map();
    for (const r of out) { const g = groupOf.get(r); oldest.set(g, Math.min(oldest.has(g) ? oldest.get(g) : Infinity, askedMs(r))); }
    const fileGroup = this.src.has(FILE_ID) ? this.src.get(FILE_ID).label : null;
    const key = g => (g === fileGroup ? -1 : 0);
    return out.sort((a, b) => { const ga = groupOf.get(a), gb = groupOf.get(b); return key(ga) - key(gb) || oldest.get(ga) - oldest.get(gb) || (ga < gb ? -1 : ga > gb ? 1 : 0) || askedMs(a) - askedMs(b); });
  }

  // Every registered source, for the empty text of the Open decisions view. The built-in file source only when `fileSet`.
  sourceList(fileSet) {
    const out = [];
    for (const [id, e] of this.src) if (!e.builtin || fileSet) out.push({ id, label: e.label });
    return out;
  }

  // Chats that asked a question that is now answered or acted on: { chat, at } (at = ms of answered_at). Rows without a chat or a time are skipped.
  closedChatRows() {
    const out = [];
    for (const e of this.src.values()) {
      for (const r of e.rows) {
        if (r.state !== 'answered' && r.state !== 'acted') continue;
        if (typeof r.chat !== 'string' || !r.chat) continue;
        const at = Date.parse(r.answered_at || '');
        if (Number.isNaN(at)) continue;
        out.push({ chat: r.chat, at });
      }
    }
    return out;
  }

  // The open row of an add-on that a page key names, with its source entry; null for anything else (the page never names a path).
  find(pid) {
    const k = this.parsePageId(pid);
    const e = k && this.src.get(k.sid);
    const row = e && e.rows.find(r => r.id === k.rid && r.state === 'open');
    return row ? { e, k, row } : null;
  }

  // Run a step row through its source. Resolves { ok, lastLine }; a throw or reject is a failure with the message. One run at a time per row.
  runStep(pid, onLine) {
    const f = this.find(pid);
    if (!f || f.row.kind !== 'step' || typeof f.e.s.run !== 'function') return Promise.resolve(null);
    this.running = this.running || new Set();
    if (this.running.has(pid)) return Promise.resolve({ ok: false, lastLine: 'This step is already running.' });
    this.running.add(pid);
    const done = () => { this.running.delete(pid); };
    const line = l => { try { onLine(clip(l, 500)); } catch { /* the page is gone */ } };
    let res;
    try { res = f.e.s.run(f.k.rid, line); } catch (err) { done(); this.warn(f.e, f.k.sid, 'run() failed: ' + msgOf(err)); return Promise.resolve({ ok: false, lastLine: msgOf(err) }); }
    return Promise.resolve(res).then(r => {
      done(); this.poll(f.k.sid, true, true);
      return { ok: !!(r && r.ok === true), lastLine: clip(r && r.lastLine, 500) };
    }, err => { done(); this.warn(f.e, f.k.sid, 'run() failed: ' + msgOf(err)); return { ok: false, lastLine: msgOf(err) }; });
  }

  // Skip a step row for now, with the reason the reader typed. Resolves { handled, message }.
  skipStep(pid, reason) {
    const f = this.find(pid);
    if (!f || typeof f.e.s.skip !== 'function') return Promise.resolve({ handled: false, message: '' });
    let res;
    try { res = f.e.s.skip(f.k.rid, clip(reason, 500)); } catch (err) { this.warn(f.e, f.k.sid, 'skip() failed: ' + msgOf(err)); return Promise.resolve({ handled: true, message: `${f.e.label}: could not skip` }); }
    return Promise.resolve(res).then(() => { this.poll(f.k.sid, true, true); return { handled: true, message: '' }; },
      err => { this.warn(f.e, f.k.sid, 'skip() failed: ' + msgOf(err)); return { handled: true, message: `${f.e.label}: could not skip` }; });
  }

  // Answer an add-on row. null when the id is not an add-on row (the caller then answers from the file).
  // Returns a Promise of { saved, message, sourceId, rowId, ok }.
  answer(pid, text) {
    const k = this.parsePageId(pid);
    if (!k) return null;
    const e = this.src.get(k.sid);
    if (!e) return Promise.resolve({ saved: false, message: 'That source is no longer registered.', sourceId: k.sid, rowId: k.rid, ok: false });
    const fail = () => ({ saved: false, message: `${e.label}: could not save the answer`, sourceId: k.sid, rowId: k.rid, ok: false });
    let res;
    try { res = e.s.answer(k.rid, text); } catch (err) { this.warn(e, k.sid, 'answer() failed: ' + msgOf(err)); return Promise.resolve(fail()); }
    return Promise.resolve(res).then(r => {
      const ok = !!(r && r.ok === true);
      if (ok) this.poll(k.sid, true, true);
      return { saved: ok, message: ok ? (r.message ? clip(r.message, 500) : 'Saved.') : (r && r.message ? clip(r.message, 500) : fail().message), sourceId: k.sid, rowId: k.rid, ok };
    }, err => { this.warn(e, k.sid, 'answer() failed: ' + msgOf(err)); return fail(); });
  }

  // Drop or Keep on an add-on row. Resolves { handled, message }.
  act(what, pid) {
    const k = this.parsePageId(pid);
    const e = k && this.src.get(k.sid);
    if (!e || typeof e.s[what] !== 'function') return Promise.resolve({ handled: false, message: '' });
    let res;
    try { res = e.s[what](k.rid); } catch (err) { this.warn(e, k.sid, what + '() failed: ' + msgOf(err)); return Promise.resolve({ handled: true, message: `${e.label}: could not save the answer` }); }
    return Promise.resolve(res).then(() => { this.poll(k.sid, true, true); return { handled: true, message: '' }; },
      err => { this.warn(e, k.sid, what + '() failed: ' + msgOf(err)); return { handled: true, message: `${e.label}: could not save the answer` }; });
  }

  dispose() { for (const e of this.src.values()) { clearTimeout(e.timer); e.subs.forEach(d => { try { d.dispose(); } catch { /* gone */ } }); } this.src.clear(); }
}

// Question phrases of add-ons: case-insensitive, whole words, matched against the reply's last text line.
const WORD = '[\\p{L}\\p{N}_]';
function phraseRegex(p) {
  const esc = p.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const first = p.trim()[0], last = p.trim().slice(-1);
  const isWord = c => new RegExp('^' + WORD + '$', 'u').test(c);
  return new RegExp((isWord(first) ? `(?<!${WORD})` : '') + esc + (isWord(last) ? `(?!${WORD})` : ''), 'iu');
}

class PhraseSet {
  constructor() { this.groups = new Set(); this.version = 0; }
  add(list) {
    const rx = [];
    const seen = new Set();
    for (const p of Array.isArray(list) ? list.slice(0, 5000) : []) {     // empty and over-long entries are skipped; the first 200 usable ones count
      if (rx.length >= MAX_PHRASES) break;
      if (typeof p !== 'string') continue;
      const t = p.trim();
      if (!t || t.length > MAX_PHRASE || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      try { rx.push(phraseRegex(t)); } catch { /* not a usable phrase */ }
    }
    const g = { rx };
    this.groups.add(g); this.version++;
    return () => { if (this.groups.delete(g)) this.version++; };
  }
  // true when the line holds a registered phrase
  test(line) { const s = String(line || ''); for (const g of this.groups) for (const r of g.rx) if (r.test(s)) return true; return false; }
  get size() { return this.groups.size; }
}

// The object an add-on gets. deps: { EventEmitter, Disposable, log(line), hub: DecisionHub, phrases: PhraseSet, onPhrases() }
function createApi(deps) {
  const Emitter = deps.EventEmitter || SimpleEmitter;
  const log = deps.log || (() => {});
  const mkDisp = fn => (deps.Disposable ? new deps.Disposable(fn) : { dispose: fn });
  const emitters = { render: new Emitter(), select: new Emitter(), answer: new Emitter() };
  // A listener that throws is caught and logged; the ribbon goes on.
  const guarded = em => (listener, thisArgs, store) => em.event(e => { try { listener.call(thisArgs, e); } catch (err) { log('add-on listener failed: ' + msgOf(err)); } }, undefined, store);
  const fire = (em, v) => { try { em.fire(v); } catch (err) { log('add-on event failed: ' + msgOf(err)); } };
  const api = {
    version: 1,
    registerDecisionSource: source => deps.hub.add(source, mkDisp),
    registerQuestionPhrases: phrases => {
      if (!Array.isArray(phrases)) throw new Error('registerQuestionPhrases: phrases must be an array of strings.');
      const undo = deps.phrases.add(phrases);
      if (deps.onPhrases) deps.onPhrases();
      return mkDisp(() => { undo(); if (deps.onPhrases) deps.onPhrases(); });
    },
    onDidRender: guarded(emitters.render),
    onDidSelectPrompt: guarded(emitters.select),
    onDidAnswer: guarded(emitters.answer),
  };
  Object.freeze(api);
  const events = {
    render: (chatId, promptCount, waitingCount) => fire(emitters.render, { chatId: String(chatId), promptCount, waitingCount }),
    select: (chatId, index) => fire(emitters.select, { chatId: String(chatId), index }),
    answer: (sourceId, rowId, answer, ok) => fire(emitters.answer, { sourceId, rowId, answer: String(answer), ok: !!ok }),
  };
  return { api, events };
}

module.exports = { createApi, DecisionHub, PhraseSet, SimpleEmitter, ID_RULE, FILE_ID, PAGE_PREFIX };
