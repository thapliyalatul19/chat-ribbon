// Prompt rail webview: renders what extension.js posts.
// Renders what extension.js posts; no network.
(function () {
  const vscode = acquireVsCodeApi();
  const $ = id => document.getElementById(id);
  const saved = vscode.getState() || {};
  let last = null;
  let expanded = new Set(saved.expanded || []);
  let filter = saved.filter || '';
  let stick = true;   // keep the newest message in view until you scroll up
  let seen = new Set();
  let pinsOpen = false;
  const notes = new Map();   // question key -> what the last option click did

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
  const save = () => vscode.setState({ expanded: [...expanded], filter });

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

  $('session').onchange = e => vscode.postMessage({ type: 'pick', file: e.target.value || null });
  $('filter').value = filter;
  $('filter').oninput = e => { filter = e.target.value; save(); render(); };
  // New content always scrolls to the newest, unless you scrolled up by hand in
  // the last 20 s. Expanding a message no longer turns following off.
  // The page html may come from an older extension.js (hot swap), so the button is made here.
  if (!$('newest')) { const nb = document.createElement('button'); nb.id = 'newest'; nb.hidden = true; nb.title = 'Scroll to the newest message'; nb.textContent = '↓ Newest'; document.body.appendChild(nb); }
  let manualAt = 0, lastSig = '';
  const atBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 60;
  const toBottom = () => requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
  window.addEventListener('scroll', () => { stick = atBottom(); $('newest').hidden = stick; });
  for (const ev of ['wheel', 'touchmove']) window.addEventListener(ev, () => { manualAt = Date.now(); }, { passive: true });
  $('newest').onclick = () => { stick = true; manualAt = 0; toBottom(); };

  window.addEventListener('message', e => {
    if (!e.data || e.data.type !== 'data') return;
    const changed = !last || last.file !== e.data.file;
    last = e.data;
    if (changed) { expanded = new Set(); stick = true; seen = null; }
    render();
  });

  function sessionOptions(m) {
    const opts = [`<option value="">● Live — newest session</option>`];
    for (const s of m.sessions) {
      const label = `${s.title || 'Unnamed'} · ${dayLabel(s.mtime)} ${time(s.mtime)} · ${s.id.slice(0, 8)}`;
      opts.push(`<option value="${esc(s.file)}"${m.pinned && s.file === m.file ? ' selected' : ''}>${esc(label)}</option>`);
    }
    return opts.join('');
  }

  // Every option is a
  // button that puts its text in the Claude chat box. It never sends: you press Enter.
  const plainQ = s => String(s || '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^\s*(\d+[.)]|[-*])\s+/, '');

  function questionCard(q, p, pinned) {
    const open = q.answer == null;
    const key = `${p.index}:${p.questions.indexOf(q)}`;
    // While a question waits, Claude Code's own question box holds
    // focus and no command can press its buttons. An option click scrolls the chat to that box.
    const pills = (q.options || []).map(o => {
      const picked = q.answer === o;
      return open
        ? `<button class="pill" data-act="goto-q" data-key="${esc(key)}" data-text="${esc(q.question)}" title="Go to this question in the chat and answer it there">${esc(o)}</button>`
        : `<span class="pill${picked ? ' picked' : ''}">${picked ? '✓ ' : ''}${esc(o)}</span>`;
    }).join('');
    const foot = open
      ? `<div class="qfoot open"><span class="dot"></span>Waiting on you</div>`
      : (q.options && q.options.includes(q.answer)) ? ''
      : `<div class="qfoot"><span class="you">You</span> ${esc(String(q.answer || '').slice(0, 12000))}</div>`;
    return `<div class="qcard${open ? ' is-open' : ''}${pinned ? ' pinned' : ''}" data-i="${p.index}">
      <div class="qhead"><span class="qicon">?</span>${q.source === 'ask' ? 'Question' : 'Asked in reply'}${pinned ? `<span class="qfrom">from message ${p.index + 1}</span>` : ''}</div>
      <div class="qtext">${/* a question is always shown in full */ md(String(q.question || '').slice(0, 12000))}</div>
      ${pills ? `<div class="pills">${pills}</div>` : ''}<div class="anote" data-key="${esc(key)}">${esc(notes.get(key) || '')}</div>${foot}</div>`;
  }

  function setNote(key, text) {
    notes.set(key, text);
    document.querySelectorAll(`.anote[data-key="${CSS.escape(key)}"]`).forEach(el => { el.textContent = text; });
  }

  function proseTag(p) {
    const qs = p.questions.filter(q => q.source !== 'ask');
    if (!qs.length) return '';
    const waiting = qs.filter(q => q.answer == null).length;
    return waiting
      ? `<div class="qtag open"><span class="dot"></span>${qs.length === 1 ? '1 question' : qs.length + ' questions'} waiting on you</div>`
      : `<div class="qtag">${qs.length === 1 ? '1 question' : qs.length + ' questions'} · answered</div>`;
  }

  function matches(p) {
    if (!filter) return true;
    const f = filter.toLowerCase();
    return (p.text + ' ' + (p.reply || '')).toLowerCase().includes(f);
  }

  function render() {
    if (!last) return;
    const m = last, d = m.data || { prompts: [], open: [] };
    $('session').innerHTML = sessionOptions(m);
    const qCount = d.prompts.reduce((n, p) => n + p.questions.length, 0);
    $('title').textContent = m.error ? 'Could not read the transcript' : (d.title || (m.file ? 'Untitled session' : 'No sessions'));
    $('meta').innerHTML = m.error ? `<span class="err">${esc(m.error)}</span>`
      : !m.file ? 'No sessions found for this workspace.'
      : `${d.prompts.length} messages · ${qCount} questions${d.files && d.files.length > 1 ? ` · ${d.files.length} files joined across /clear` : ''}`;
    $('live').className = m.pinned ? 'live off' : 'live';

    // The
    // pinned area is ONE line (count + newest open question); click opens the list, capped height.
    const newest = d.open[d.open.length - 1];
    $('pins').innerHTML = d.open.length
      ? `<div class="pinhead" data-act-pins="1"><span class="dot"></span>Waiting on you <span class="count">${d.open.length}</span>` +
        `<span class="pinpeek">${pinsOpen ? 'hide' : esc(clip(plainQ(newest.question), 70))}</span></div>` +
        (pinsOpen ? `<div class="pinlist">${d.open.map(q => questionCard(q, d.prompts[q.promptIndex], true)).join('')}</div>` : '')
      : '';
    $('pins').className = d.open.length ? 'has' + (pinsOpen ? ' expanded' : '') : '';

    const firstRender = seen === null;
    const nowSeen = new Set();
    let prevPart = 0, prevDay = '';
    const rows = d.prompts.filter(matches);
    $('rail').innerHTML = rows.length ? rows.map(p => {
      let pre = '';
      if (p.part !== undefined && p.part !== prevPart) pre += `<div class="divider"><span>Window cleared</span></div>`;
      prevPart = p.part;
      const dk = dayKey(p.ts);
      if (dk && dk !== prevDay) pre += `<div class="divider day"><span>${dayLabel(p.ts)}</span></div>`;
      prevDay = dk;
      nowSeen.add(p.index);
      const fresh = !firstRender && !seen.has(p.index) ? ' fresh' : '';
      const ex = true;                                  // replies are always fully expanded
      const isCmd = p.kind === 'command';
      const you = isCmd
        ? `<div class="cmd"><code>${esc(clip(p.text, 120))}</code></div>`
        : `<div class="bubble you-b">${ex ? md(p.text) : esc(clip(p.text, 240))}</div>`;
      // A message sent mid-turn shares the turn's reply: show it once, under the last of them.
      const nx = d.prompts[p.index + 1];
      const dup = nx && nx.kind === 'mid-turn' && nx.reply === p.reply;
      const hasReply = !dup && !!(p.reply && p.reply.trim());
      const replyBody = !hasReply ? (p.questions.length || dup ? '' : '<span class="dim">No reply text</span>')
        : ex ? md(String(p.reply).slice(0, 12000)) + (p.reply.length > 12000 ? '<p class="dim">…</p>' : '')
        : esc(clip(plainQ(p.replyFirstLine), 220));
      const more = hasReply && !ex && (p.reply.trim().length > p.replyFirstLine.length + 2) ? `<span class="more">Show full reply</span>` : '';
      // the turn as it happened: each text and each question in order (segments).
      let segs = '';
      if (p.segments && p.segments.length) {
        const texts = p.segments.filter(sg => sg.type === 'text');
        const clipped = texts.some(sg => sg.text.replace(/\s+/g, ' ').trim().length > 220 || /\n/.test(sg.text.trim()));
        segs = p.segments.map((sg, k) => {
          if (sg.type === 'ask') return p.questions[sg.q] ? questionCard(p.questions[sg.q], p, false) : '';
          const last = texts[texts.length - 1] === sg;
          const body = ex ? md(String(sg.text).slice(0, 12000)) : esc(clip(plainQ(sg.text.split(/\r?\n/).find(l => l.trim()) || ''), 220));
          return `<div class="bubble me-b${ex ? ' full' : ''}">${body}${last && clipped && !ex ? '<span class="more">Show full reply</span>' : ''}</div>`;
        }).join('');
      }
      return `${pre}<div class="turn${ex ? ' ex' : ''}${fresh}" data-i="${p.index}">
        <div class="you-row">
          <div class="stamp">${p.kind === 'mid-turn' ? '<span class="mid">sent while I was working</span>' : ''}${time(p.ts)}</div>
          ${you}
        </div>
        <div class="me-row">
          <div class="avatar"${segs || replyBody || more || p.questions.length ? '' : ' style="visibility:hidden"'}>✦</div>
          <div class="me-col">
            ${segs ? segs : (replyBody || more ? `<div class="bubble me-b${ex ? ' full' : ''}">${replyBody}${more}</div>` : '') +
              p.questions.filter(q => q.source === 'ask').map(q => questionCard(q, p, false)).join('')}
            ${proseTag(p)}
            <div class="actions">
              <button data-act="copy-prompt" data-i="${p.index}" title="Copy your message">Copy message</button>
              <button data-act="copy-reply" data-i="${p.index}" title="Copy the reply">Copy reply</button>
              <button data-act="jump" data-i="${p.index}" title="Scroll the Claude chat to this message (uses the chat's find box)">Jump to in chat</button>
            </div>
          </div>
        </div>
      </div>`;
    }).join('') : `<div class="empty">${filter ? 'Nothing matches the filter.' : 'No messages yet.'}</div>`;
    seen = nowSeen;
    // Mid-turn messages join the running turn, so count what is rendered, not the message count.
    const sig = $('rail').innerHTML.length + ':' + d.prompts.length;
    const grew = sig !== lastSig; lastSig = sig;
    if (stick || (grew && !firstRender && Date.now() - manualAt > 20000) || firstRender) toBottom();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (b) {
      if (b.dataset.act === 'goto-q') {
        const key = b.dataset.key;
        setNote(key, 'Answer in the chat: its question box has the same options.');
        vscode.postMessage({ type: 'jump', text: b.dataset.text });
        b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 900);
        return;
      }
      const p = last.data.prompts[+b.dataset.i];
      if (b.dataset.act === 'copy-prompt') vscode.postMessage({ type: 'copy', text: p.text });
      if (b.dataset.act === 'copy-reply') vscode.postMessage({ type: 'copy', text: p.reply });
      if (b.dataset.act === 'jump') vscode.postMessage({ type: 'jump', i: p.index, text: p.text });
      b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 900);
      return;
    }
    if (e.target.closest('pre') && e.target.closest('.ex')) return;
    if (e.target.closest('[data-act-pins]')) { pinsOpen = !pinsOpen; render(); return; }
    const pin = e.target.closest('#pins .qcard');
    if (pin) {
      const i = +pin.dataset.i; expanded.add(i); pinsOpen = false; save(); stick = false; manualAt = Date.now(); render();
      const row = document.querySelector(`#rail .turn[data-i="${i}"]`);
      if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); row.classList.add('flash'); }
      return;
    }
    const turn = e.target.closest('#rail .turn');
    if (turn) {
      if (window.getSelection && String(window.getSelection()).length) return;   // let the user select text
      const i = +turn.dataset.i; expanded.has(i) ? expanded.delete(i) : expanded.add(i); save(); stick = atBottom(); render();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
