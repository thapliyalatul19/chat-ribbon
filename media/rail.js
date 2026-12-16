// Ribbon webview: renders what extension.js posts; makes no network requests.
// One scroll (the page); the page is patched turn by turn (each turn a node keyed by its transcript uuid), the
// reader's place is kept, and "Newest" counts what arrived. The pinned "Waiting on you" bar comes from the
// decision file when one is configured (data.ledger).
(function () {
  const vscode = acquireVsCodeApi();
  const $ = id => document.getElementById(id);
  const HP = window.HP || { collect: () => '', first: () => undefined, any: () => false, each: () => {}, ctx: {}, fit: () => 0, scrollBelow: el => el.scrollIntoView() };   // optional modules (media/hp-core.js)
  const saved = vscode.getState() || {};
  let last = null;
  let filter = saved.filter || '';
  let stick = true;            // following the newest turn: true only while the reader is at the bottom
  let newCount = 0;            // turns that arrived while the reader was scrolled up
  let firstRender = true;
  let pinsOpen = false;        // transcript-only fallback bar (no decision file)
  const notes = new Map();     // question key -> what the last option click did
  const lnotes = new Map();    // decision id -> what the last answer click did
  const sending = new Set();   // decision ids with an answer in flight
  const qfull = new Set();     // decision ids whose question is shown whole (not one line)
  const unfolded = new Set();  // long replies the reader opened
  const nodes = new Map();     // turn key -> { el, html }
  let sessHtml = '', metaHtml = '', ledgerHtml = '', ledgerAll = false, pendingJump = null, emptyEl = null;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const time = ts => ts ? new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const dayKey = ts => ts ? new Date(ts).toDateString() : '';
  const dayLabel = ts => {
    if (!ts) return '';
    const d = new Date(ts), now = new Date();
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  };
  const save = () => vscode.setState({ filter });
  // A refresh with no change must write nothing: these set a value only when it differs.
  const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const setClass = (el, v) => { if (el.className !== v) el.className = v; };

  // Small, safe markdown: escape first, then fences, inline code, bold, italics, headings, lists.
  function md(src) {
    const parts = String(src || '').split(/```[^\n]*\n?/);
    return parts.map((chunk, i) => {
      if (i % 2) return `<pre><code>${esc(chunk.replace(/\n$/, ''))}</code></pre>`;
      const lines = esc(chunk).split(/\r?\n/);
      let html = '', list = null;
      const inline = t => t
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<span class="link" title="$2">$1</span>');
      const close = () => { if (list) { html += `</${list}>`; list = null; } };
      for (const ln of lines) {
        let m;
        if ((m = /^\s*[-*]\s+(.*)$/.exec(ln))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; continue; }
        if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(ln))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; continue; }
        close();
        if ((m = /^#{1,6}\s+(.*)$/.exec(ln))) { html += `<div class="h">${inline(m[1])}</div>`; continue; }
        if ((m = /^&gt;\s?(.*)$/.exec(ln))) { html += `<blockquote>${inline(m[1])}</blockquote>`; continue; }
        if (!ln.trim()) { html += '<div class="gap"></div>'; continue; }
        html += `<p>${inline(ln)}</p>`;
      }
      close();
      return html;
    }).join('');
  }

  if (!$('newest')) { const nb = document.createElement('button'); nb.id = 'newest'; nb.hidden = true; nb.title = 'Scroll to the newest message'; nb.textContent = '↓ Newest'; document.body.appendChild(nb); }
  if (!$('ledger')) { const s = document.createElement('section'); s.id = 'ledger'; const ref = $('pins') || $('rail'); ref.parentNode.insertBefore(s, ref); }

  $('session').onchange = e => vscode.postMessage({ type: 'pick', sid: e.target.value || '' });
  $('filter').value = filter;
  $('filter').oninput = e => { filter = e.target.value; save(); render(); };
  HP.ctx.filter = () => filter;
  HP.ctx.last = () => last;
  HP.ctx.post = m => vscode.postMessage(m);
  HP.ctx.setFilter = v => { filter = v; $('filter').value = v; save(); render(); };

  // ---- scroll: one scroll, the page. Following the newest turn only while the reader sits at the bottom. ----
  const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 60;
  const toBottom = () => window.scrollTo(0, document.documentElement.scrollHeight);
  const showNewest = () => { const b = $('newest'); if (b.hidden !== stick) b.hidden = stick; setText(b, newCount ? `↓ ${newCount} new` : '↓ Newest'); };
  window.addEventListener('scroll', () => { stick = atBottom(); if (stick) newCount = 0; showNewest(); }, { passive: true });
  window.addEventListener('resize', () => { setHdr(); HP.fit(); });
  $('newest').onclick = () => { stick = true; newCount = 0; toBottom(); showNewest(); };
  const setHdr = () => {
    const h = document.querySelector('header'), root = document.documentElement.style;
    if (h) root.setProperty('--hdr', h.offsetHeight + 'px');
    root.setProperty('--vh2', window.innerHeight * 2 + 'px');   // a folded reply is two screens tall
  };

  window.addEventListener('message', e => {
    const m = e.data;
    if (!m) return;
    if (HP.any('onMessage', m, HP.ctx)) return;
    if (m.type === 'result') return onResult(m);
    if (m.type !== 'data') return;
    const fileChanged = !last || last.file !== m.file;
    last = m;
    if (fileChanged) resetRail();
    render();
    if (pendingJump && last.file === pendingJump.file) { const j = pendingJump; pendingJump = null; jumpTo(j.turn); }
  });

  // A different session: nothing carries over.
  function resetRail() {
    nodes.clear(); $('rail').innerHTML = ''; emptyEl = null; unfolded.clear();
    firstRender = true; stick = true; newCount = 0;
  }

  function sessionOptions(m) {
    const opts = [`<option value="">● Live — newest session</option>`];
    for (const s of m.sessions) {
      const label = `${s.title || 'Unnamed'} · ${dayLabel(s.mtime)} ${time(s.mtime)} · ${s.id.slice(0, 8)}`;
      opts.push(`<option value="${esc(s.sid)}"${m.pinned && s.file === m.file ? ' selected' : ''}>${esc(label)}</option>`);
    }
    return opts.join('');
  }

  // While a question waits, Claude Code's own question box holds focus and no command can press its buttons, so the ribbon
  // never offers the options as buttons; at most one button scrolls the chat to that box (it never types or sends).
  const plainQ = s => String(s || '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^\s*(\d+[.)]|[-*])\s+/, '');

  function questionCard(q, p, pinned) {
    const open = q.answer == null;
    const key = `${p.index}:${q.qi !== undefined ? q.qi : p.questions.indexOf(q)}`;
    // A waiting menu cannot be answered here: no command reaches Claude Code's question box. Its options are plain labels
    // (never buttons, so nothing looks answerable), the card says where to answer, and only when scrolling the chat is on
    // is there ONE button that scrolls the chat to the question.
    const jumpOn = !!(last && last.jumpOn === true);
    const pills = (q.options || []).map(o => {
      const picked = q.answer === o;
      return `<span class="pill${picked ? ' picked' : ''}">${picked ? '✓ ' : ''}${esc(o)}</span>`;
    }).join('');
    const how = open ? `<div class="qhow">Answer in the chat. The ribbon cannot press the chat's question box${jumpOn ? '' : ', and scrolling the chat is off'}.</div>` : '';
    const go = open && jumpOn ? `<button class="gobtn" data-act="goto-q" data-key="${esc(key)}" title="Scroll the chat to this question; you answer it there">Go to this question in the chat</button>` : '';
    const foot = open
      ? `<div class="qfoot open"><span class="dot"></span>Waiting on you</div>`
      : (q.options && q.options.includes(q.answer)) ? ''
      : `<div class="qfoot"><span class="you">You</span> ${esc(String(q.answer || '').slice(0, 12000))}</div>`;
    return `<div class="qcard${open ? ' is-open' : ''}${pinned ? ' pinned' : ''}" data-i="${p.index}">
      <div class="qhead"><span class="qicon">?</span>${q.source === 'ask' ? 'Answer requested' : 'Possible question'}${pinned ? `<span class="qfrom">from message ${p.index + 1}</span>` : ''}</div>
      <div class="qtext">${/* a question is always shown in full */ md(String(q.question || '').slice(0, 12000))}</div>
      ${how}${pills ? `<div class="pills">${pills}</div>` : ''}${go}<div class="anote" data-key="${esc(key)}">${esc(notes.get(key) || '')}</div>${foot}</div>`;
  }

  function setNote(key, text) {
    notes.set(key, text);
    document.querySelectorAll(`.anote[data-key="${CSS.escape(key)}"]`).forEach(el => { el.textContent = text; });
  }

  function proseTag(p) {
    const qs = p.questions.filter(q => q.source !== 'ask');
    if (!qs.length) return '';
    const waiting = qs.filter(q => q.answer == null).length;
    const n = qs.length === 1 ? '1 possible question' : qs.length + ' possible questions';
    return waiting
      ? `<div class="qtag open"><span class="dot"></span>${n} waiting on you</div>`
      : `<div class="qtag">${n} · answered</div>`;
  }

  function matches(p) {
    if (!filter) return true;
    const r = HP.first('matches', p, filter);
    if (r !== undefined) return r;
    const f = filter.toLowerCase();
    return (p.text + ' ' + (p.reply || '')).toLowerCase().includes(f);
  }

  const turnKey = p => p.tid || ((p.file || '') + ':' + p.line) || ('i' + p.index);

  // ---- one turn as html (a day / window divider, your message, the reply). Never carries the "fresh" class:
  // that is put on the element when it is first added, so two renders of an unchanged turn give equal strings. ----
  function turnHtml(p, d, prevDay, prevPart) {
    let pre = '';
    if (p.part !== undefined && p.part !== prevPart) pre += `<div class="divider"><span>Window cleared</span></div>`;
    const dk = dayKey(p.ts);
    if (dk && dk !== prevDay) pre += `<div class="divider day"><span>${dayLabel(p.ts)}</span></div>`;
    const ex = true;                                  // replies are shown whole; only a very long one is folded (applyFold)
    const isCmd = p.kind === 'command';
    const you = isCmd
      ? `<div class="cmd"><code>${esc(clip(p.text, 120))}</code></div>`
      : `<div class="bubble you-b">${ex ? md(p.text) : esc(clip(p.text, 240))}</div>`;
    // A message sent mid-turn shares the turn's reply: show it once, under the last of them.
    const nx = d.prompts[p.index + 1];
    const dup = nx && nx.kind === 'mid-turn' && nx.reply === p.reply;
    const hasReply = !dup && !!(p.reply && p.reply.trim());
    const replyBody = !hasReply ? (p.questions.length || dup ? '' : '<span class="dim">No reply text</span>')
      : md(String(p.reply).slice(0, 12000)) + (p.reply.length > 12000 ? '<p class="dim">…</p>' : '');
    // 0.3.7: the turn as it happened: each text and each question in order (segments).
    let segs = '';
    if (p.segments && p.segments.length) {
      segs = p.segments.map(sg => {
        if (sg.type === 'ask') return p.questions[sg.q] ? questionCard(p.questions[sg.q], p, false) : '';
        return `<div class="bubble me-b full">${md(String(sg.text).slice(0, 12000))}</div>`;
      }).join('');
    }
    return `${pre}<div class="turn ex" data-i="${p.index}">
        <div class="you-row">
          <div class="stamp">${p.kind === 'mid-turn' ? '<span class="mid">sent while I was working</span>' : ''}${HP.first('stamp', p, HP.ctx) || time(p.ts)}</div>
          ${you}
        </div>
        <div class="me-row">
          <div class="avatar"${segs || replyBody || p.questions.length ? '' : ' style="visibility:hidden"'}>R</div>
          <div class="me-col">
            ${segs ? segs : (replyBody ? `<div class="bubble me-b full">${replyBody}</div>` : '') +
              p.questions.filter(q => q.source === 'ask').map(q => questionCard(q, p, false)).join('')}
            ${proseTag(p)}
            <div class="actions">
              <button data-act="copy-prompt" data-i="${p.index}" title="Copy your message">Copy message</button>
              <button data-act="copy-reply" data-i="${p.index}" title="Copy the reply">Copy reply</button>
              <button data-act="jump" data-i="${p.index}" title="Scroll the Claude chat to this message (uses the chat's find box)">Jump to in chat</button>
              ${HP.collect('actions', p, HP.ctx)}
            </div>
            ${HP.collect('foot', p, HP.ctx)}
          </div>
        </div>
      </div>`;
  }

  // A reply longer than ~3 screens is folded to 2 screens with a Show more / Show less button. The fold clips
  // (overflow: clip), it never scrolls: the page is the only scroll.
  function applyFold(el, key) {
    const limit = window.innerHeight * 3;
    el.querySelectorAll('.bubble.me-b').forEach((b, j) => {
      if (b.scrollHeight <= limit) return;
      const id = key + '#' + j, open = unfolded.has(id);
      b.dataset.fold = id; b.classList.add('foldable'); b.classList.toggle('folded', !open);
      const t = document.createElement('button');
      t.className = 'foldtoggle'; t.dataset.act = 'fold'; t.dataset.fold = id; t.textContent = open ? 'Show less' : 'Show more';
      b.after(t);
    });
  }

  // The first turn under the pinned header (and decisions bar): its key and where its top edge sits in the window.
  function topAnchor() {
    const h = document.querySelector('header'), lg = $('ledger');
    let hb = h ? h.getBoundingClientRect().bottom : 0;
    if (lg && lg.classList.contains('has')) hb = Math.max(hb, lg.getBoundingClientRect().bottom);
    for (const n of $('rail').children) {
      if (!n.dataset || !n.dataset.key) continue;
      const r = n.getBoundingClientRect();
      if (r.bottom > hb + 1) return { key: n.dataset.key, top: r.top };
    }
    return null;
  }

  // Bring the page to the keyed turns: remove the gone, add the new, replace the changed, leave the rest alone.
  function patchRail(items, fresh) {
    const rail = $('rail');
    const want = new Set(items.map(i => i.key));
    for (const [k, n] of [...nodes]) if (!want.has(k)) { n.el.remove(); nodes.delete(k); }
    if (emptyEl && items.length) { emptyEl.remove(); emptyEl = null; }
    let ref = rail.firstChild, added = 0; const toFold = [];
    for (const it of items) {
      let n = nodes.get(it.key);
      if (!n || n.html !== it.html) {
        const el = document.createElement('div');
        el.className = 'tw'; el.dataset.key = it.key; el.innerHTML = it.html;
        if (n) { if (ref === n.el) ref = el; n.el.replaceWith(el); }
        else { added++; if (fresh) { const t = el.querySelector('.turn'); if (t) t.classList.add('fresh'); } }
        n = { el, html: it.html }; nodes.set(it.key, n);
        toFold.push([el, it.key]);
      }
      if (n.el === ref) ref = ref.nextSibling; else rail.insertBefore(n.el, ref);
    }
    toFold.forEach(([el, key]) => applyFold(el, key));   // measured once the node is in the page
    return added;
  }

  const mb = n => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : Math.round(n / 1048576) + ' MB');

  function render() {
    if (!last) return;
    const m = last, d = m.data || { prompts: [], open: [] }, L = m.ledger || null;
    setHdr();
    const so = sessionOptions(m);
    if (so !== sessHtml) { sessHtml = so; $('session').innerHTML = so; }
    const qCount = d.prompts.reduce((n, p) => n + p.questions.length, 0);
    const how = m.match || null, none = m.empty || null;
    setText($('title'), m.error ? 'Could not read the transcript' : how ? how.text : none ? none.head : (d.title || (m.file ? 'Untitled session' : 'No sessions')));
    $('title').title = $('title').textContent;
    // When the header does not name the chat (a guess), say which one is on screen.
    const showing = how && (how.kind === 'ambiguous' || how.kind === 'nomatch') ? `showing ${esc(clip(d.title || 'Untitled session', 60))} · ` : '';
    const files = (d.files && d.files.length > 1 ? ` · ${d.files.length} files joined across /clear` : '') +
      (d.truncated ? ` · showing the last ${mb(d.truncated.read)} of ${mb(d.truncated.size)} (older messages are not read)` : '') +
      (d.cutPrompts ? ` · showing the last ${d.cutPrompts.shown} of ${d.cutPrompts.total} prompts` : '');
    const nMsg = d.prompts.length + (d.prompts.length === 1 ? ' message' : ' messages');
    // Header: with a decision file the count is its open records; without one it is the transcript's questions.
    const mh = m.error ? `<span class="err">${esc(m.error)}</span>`
      : !m.file ? (none ? '' : 'No sessions found for this workspace.')
      : L ? `${showing}${nMsg} · <span class="mw${L.waiting.length ? ' on' : ''}">${L.waiting.length} waiting on you</span>${files}`
      : `${showing}${nMsg} · ${qCount} question${qCount === 1 ? '' : 's'}${files}`;
    if (mh !== metaHtml) { metaHtml = mh; $('meta').innerHTML = mh; }
    setClass($('live'), m.pinned ? 'live off' : 'live');
    renderLedger(L);

    // No decision file: the pinned strip is drawn from the transcript's open questions.
    const newest = d.open[d.open.length - 1];
    const usePins = !L && d.open.length;
    const ph = usePins
      ? `<div class="pinhead" data-act-pins="1"><span class="dot"></span>Waiting on you <span class="count">${d.open.length}</span>` +
        `<span class="pinpeek">${pinsOpen ? 'hide' : (newest.source === 'ask' ? 'Answer requested: ' : 'Possible question: ') + esc(clip(plainQ(newest.question), 70))}</span></div>` +
        (pinsOpen ? `<div class="pinlist">${d.open.map(q => questionCard(q, d.prompts[q.promptIndex], true)).join('')}</div>` : '')
      : '';
    if ($('pins').innerHTML !== ph) $('pins').innerHTML = ph;
    setClass($('pins'), usePins ? 'has' + (pinsOpen ? ' expanded' : '') : '');

    // The page, turn by turn.
    const rows = d.prompts.filter(matches);
    const items = [], seen = new Set(); let prevPart = 0, prevDay = '';
    rows.forEach(p => {
      let key = turnKey(p); while (seen.has(key)) key += '+';
      seen.add(key);
      items.push({ key, html: turnHtml(p, d, prevDay, prevPart) });
      prevPart = p.part; prevDay = dayKey(p.ts);
    });
    // The 0.4.0 page was rebuilt on every refresh; here an unchanged page is left alone (no DOM write at all).
    if (!firstRender) stick = atBottom();
    const anchor = (!firstRender && !stick) ? topAnchor() : null;
    if (!items.length) {
      for (const [, n] of nodes) n.el.remove();
      nodes.clear();
      const msg = none
        ? `<div class="empty" data-kind="${esc(none.kind)}"><div class="ehead">${esc(none.head)}</div>${none.text ? `<div class="etext">${esc(none.text)}</div>` : ''}${none.next.map(n => `<div class="enext">${esc(n)}</div>`).join('')}</div>`
        : `<div class="empty">${filter ? 'Nothing matches the filter.' : 'No messages yet.'}</div>`;
      if (!emptyEl || emptyEl.outerHTML !== msg) { if (emptyEl) emptyEl.remove(); const t = document.createElement('div'); t.innerHTML = msg; emptyEl = t.firstChild; $('rail').appendChild(emptyEl); }
    } else {
      const added = patchRail(items, !firstRender);
      if (!firstRender && !stick && added) newCount += added;
    }
    if (firstRender || stick) { toBottom(); requestAnimationFrame(() => { if (stick) toBottom(); }); }
    else if (anchor) {
      const n = nodes.get(anchor.key);
      if (n) { const dy = n.el.getBoundingClientRect().top - anchor.top; if (Math.abs(dy) >= 1) window.scrollBy(0, dy); }
    }
    firstRender = false;
    showNewest();
    HP.each('afterRender', HP.ctx);
  }

  // ---- the pinned "Waiting on you" bar: open records of the decision file ----
  // Source of a bar row: the file's rows carry no source id; an add-on row carries it (the label is read as in decisions.js).
  const gKey = r => r.source || '';
  const gLabel = r => {
    if (r.group) return String(r.group);
    if (!r.source) return 'Decision file';
    const a = String(r.asker || ''), i = a.indexOf(' · ');
    return i > 0 ? a.slice(0, i) : (a || 'Add-on');
  };

  // A row id of an add-on source holds NUL characters, which an HTML attribute cannot carry. Buttons name the row by its
  // position in the list drawn (data-n); the id is read back from that list.
  let ledgerRows = [];
  const rowId = b => (b.dataset.n !== undefined && ledgerRows[+b.dataset.n] ? ledgerRows[+b.dataset.n].id : b.dataset.id);

  function renderLedger(L) {
    const el = $('ledger');
    const rows = L ? L.waiting : [];
    ledgerRows = rows;
    let h = '';
    if (rows.length) {
      const cap = 3, shown = ledgerAll ? rows : rows.slice(0, cap);
      const heads = new Set(rows.map(gKey)).size >= 2;   // source headings only when two or more sources are open
      let prevG = null;
      h = `<div class="lhead"><span class="dot"></span>Waiting on you <span class="count">${rows.length}</span></div>` +
        shown.map((r) => {
          const n = rows.indexOf(r);
          const gh = heads && gKey(r) !== prevG ? `<div class="lgroup">${esc(gLabel(r))}</div>` : '';
          prevG = gKey(r);
          const full = qfull.has(r.id), busy = sending.has(r.id), note = lnotes.get(r.id) || '';
          const blocks = r.blocks ? `<span class="lb"> · blocks: ${esc(r.blocks)}</span>` : '';
          const btns = (r.options || []).map(o => `<button class="pill ans${o.recommended ? ' rec' : ''}" data-act="ans" data-n="${n}" data-id="${esc(r.id)}" data-k="${esc(o.key)}"${busy ? ' disabled' : ''}>${o.recommended ? '★ ' : ''}${esc(o.label)}</button>`).join('');
          const dk = (r.canDrop === true ? `<button class="pill ans dk" data-act="dropd" data-n="${n}"${busy ? ' disabled' : ''}>Drop</button>` : '') +
            (r.canKeep === true ? `<button class="pill ans dk" data-act="keepd" data-n="${n}"${busy ? ' disabled' : ''}>Keep</button>` : '');
          return gh + `<div class="lrow" data-id="${esc(r.id)}"><div class="lline">` +
            `<span class="lq${full ? ' full' : ''}" data-act="lq" data-id="${esc(r.id)}" title="${esc(r.question)}">${esc(r.question)}${blocks}</span>` +
            `<span class="lage">${esc(r.ageText)}</span></div>` +
            (btns || dk ? `<div class="lbtns">${btns}${dk}</div>` : '<div class="lbtns dim">No buttons on this one: answer it in the Open decisions view.</div>') +
            `<div class="lnote">${esc(note)}</div></div>`;
        }).join('') +
        (rows.length > cap ? `<button class="lmore" data-act="lmore">${ledgerAll ? 'Show fewer' : `Show ${rows.length - cap} more`}</button>` : '');
    }
    if (h !== ledgerHtml) { ledgerHtml = h; el.innerHTML = h; }
    setClass(el, rows.length ? (el.classList.contains('loose') ? 'has loose' : 'has') : '');
    HP.fit();
  }

  function onResult(r) {
    sending.delete(r.id);
    lnotes.set(r.id, r.saved ? `Recorded in the decision file at ${r.sentAt}.` : `NOT recorded: ${r.message}`);
    if (last) renderLedger(last.ledger || null);
  }

  // Go to a turn: by its key, else the newest turn. Moves the view only because the reader asked.
  function jumpTo(turn) {
    let n = turn && nodes.get(turn);
    if (!n) { const ks = [...nodes.keys()]; n = ks.length ? nodes.get(ks[ks.length - 1]) : null; }
    if (!n) return;
    stick = false;
    HP.scrollBelow(n.el);
    const t = n.el.querySelector('.turn'); if (t) { t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1500); }
    stick = atBottom(); showNewest();
  }

  document.addEventListener('keydown', e => { HP.any('onKey', e, HP.ctx); });

  document.addEventListener('click', e => {
    if (HP.any('onClick', e, HP.ctx)) return;
    const b = e.target.closest('button[data-act], [data-act]');
    if (b && b.dataset.act) {
      const act = b.dataset.act;
      if (act === 'goto-q') {
        const key = b.dataset.key;
        setNote(key, 'Answer in the chat: its question box has the same options.');
        const [pi, qi] = String(key).split(':').map(Number);
        vscode.postMessage({ type: 'jump', i: pi, q: qi });
        b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 900);
        return;
      }
      if (act === 'ans') {
        const rid = rowId(b);
        sending.add(rid); lnotes.set(rid, 'Sending…');
        vscode.postMessage({ type: 'answerDecision', id: rid, text: b.dataset.k, dk: (last && last.ledger && last.ledger.dk) || '' });
        renderLedger(last && last.ledger || null);
        return;
      }
      if (act === 'dropd' || act === 'keepd') {
        vscode.postMessage({ type: act === 'dropd' ? 'dropDecision' : 'keepDecision', id: rowId(b) });
        return;
      }
      if (act === 'lq') { const id = b.dataset.id; qfull.has(id) ? qfull.delete(id) : qfull.add(id); ledgerHtml = ''; renderLedger(last && last.ledger || null); return; }
      if (act === 'lmore') { ledgerAll = !ledgerAll; ledgerHtml = ''; renderLedger(last && last.ledger || null); return; }
      if (act === 'fold') {
        const id = b.dataset.fold, bub = document.querySelector(`.bubble[data-fold="${CSS.escape(id)}"]`); if (!bub) return;
        const opening = !unfolded.has(id), mark = (opening ? bub : b).getBoundingClientRect().top;
        opening ? unfolded.add(id) : unfolded.delete(id);
        bub.classList.toggle('folded', !opening); b.textContent = opening ? 'Show less' : 'Show more';
        const dy = (opening ? bub : b).getBoundingClientRect().top - mark; if (Math.abs(dy) >= 1) window.scrollBy(0, dy);   // keep the reader's place
        return;
      }
      if (b.dataset.i !== undefined && last) {
        const p = last.data.prompts[+b.dataset.i];
        if (act === 'copy-prompt') vscode.postMessage({ type: 'copy', i: p.index, what: 'prompt' });
        if (act === 'copy-reply') vscode.postMessage({ type: 'copy', i: p.index, what: 'reply' });
        if (act === 'jump') vscode.postMessage({ type: 'jump', i: p.index });
        b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 900);
      }
      return;
    }
    if (e.target.closest('[data-act-pins]')) { pinsOpen = !pinsOpen; if (last) render(); return; }
    const pin = e.target.closest('#pins .qcard');
    if (pin) {
      const i = +pin.dataset.i; pinsOpen = false; if (last) render();
      const row = document.querySelector(`#rail .turn[data-i="${i}"]`);
      if (row) { HP.scrollBelow(row); row.classList.add('flash'); }
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
