// Open decisions view: one question at a time as a whole card, option buttons, your own answer box.
// Renders what extension.js posts; makes no network requests. Text is set with textContent, never as HTML.
(function () {
  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');
  let data = { open: [], done: [], error: null, file: '', dk: '', truncated: null };
  let idx = 0;
  let curId = null;
  const notes = new Map();   // decision id -> the result of the last answer click
  const sending = new Set();
  const drafts = new Map();  // decision id -> text typed so far
  // The "Open decisions" section opens by itself when a new open question appears and collapses by itself when the last one
  // is answered. The reader can still open or close it by hand; the next new question opens it again.
  let sectOpen = false, prevIds = new Set();
  // The host sends the list every 5 s. An unchanged list is not redrawn, so typing and open sections are left alone.
  let doneOpen = false, lastKey = null;
  const hhmm = iso => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? '' : new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  // "Answer saved 09:20", then "Read by <who> 09:21" when the consumer wrote a read line, else "not read yet" once the wait ran out.
  function delivery(d) {
    const v = d.delivery;
    if (!v) return null;
    const line = el('div', 'deliv' + (v.late ? ' late' : ''));
    const saved = hhmm(v.savedAt);
    line.append(el('span', 'saved', saved ? 'Answer saved ' + saved : 'Answer saved'));
    if (v.read) line.append(el('span', 'read', ' · ' + (d.state === 'acted' && !v.readBy ? 'Acted on' : 'Read by ' + (v.readBy || 'the asker')) + (hhmm(v.readAt) ? ' ' + hhmm(v.readAt) : '')));
    else if (v.late) line.append(el('span', 'unread', ' · not read yet'));
    return line;
  }

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const when = iso => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? '' : new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };

  function send(id, text) {
    const t = String(text || '').trim();
    if (!t || sending.has(id)) return;
    sending.add(id); notes.set(id, 'Saving…');
    vscode.postMessage({ type: 'answer', id, text: t, dk: data.dk || '' });
    render();
  }

  // Which source a row comes from: the file's rows carry no source id; an add-on row carries its source id, and its asker
  // reads "<label>" or "<label> · <asker>" (the host sends no label field of its own, so the label is read from there).
  const groupKey = d => d.source || '';
  const groupLabel = d => {
    if (d.group) return String(d.group);
    if (!d.source) return 'Decision file';
    const a = String(d.asker || ''), i = a.indexOf(' · ');
    return i > 0 ? a.slice(0, i) : (a || 'Add-on');
  };
  const askerText = (d, heading) => {
    const a = String(d.asker || '');
    if (!heading || !d.source) return a;
    const pre = groupLabel(d);
    return a === pre ? '' : (a.startsWith(pre + ' · ') ? a.slice(pre.length + 3) : a);
  };

  function card(d, n, total, heading) {
    const c = el('div', 'card');
    if (heading) c.append(el('div', 'group', groupLabel(d)));
    const head = el('div', 'head');
    head.append(el('span', 'qicon', '?'), el('span', 'asker', askerText(d, heading) || 'A question for you'));
    if (d.asked_at) head.append(el('span', 'when', 'asked ' + when(d.asked_at)));
    c.append(head);
    c.append(el('div', 'question', d.question));
    if (d.blocks) c.append(el('div', 'blocks', 'Blocks: ' + d.blocks));
    const busy = sending.has(d.id);
    if (d.options.length) {
      const box = el('div', 'opts');
      d.options.forEach(o => {
        const b = el('button', 'opt' + (o.recommended ? ' rec' : ''), (o.recommended ? '★ ' : '') + o.label);
        b.disabled = busy; b.title = o.recommended ? 'Recommended' : '';
        b.onclick = () => send(d.id, o.key);
        box.append(b);
      });
      c.append(box);
    }
    const ta = el('textarea'); ta.placeholder = 'Or write your own answer'; ta.rows = 3; ta.value = drafts.get(d.id) || ''; ta.disabled = busy;
    ta.oninput = () => drafts.set(d.id, ta.value);
    const go = el('button', 'primary', 'Send answer'); go.disabled = busy;
    go.onclick = () => send(d.id, ta.value);
    c.append(ta, go);
    if (d.canDrop === true || d.canKeep === true) {
      const row = el('div', 'dk');
      [['canDrop', 'drop', 'Drop'], ['canKeep', 'keep', 'Keep']].forEach(([flag, type, text]) => {
        if (d[flag] !== true) return;
        const b = el('button', 'btn ' + type, text); b.disabled = busy;
        b.onclick = () => vscode.postMessage({ type, id: d.id });
        row.append(b);
      });
      c.append(row);
    }
    c.append(el('div', 'note', notes.get(d.id) || ''));
    return c;
  }

  function render() {
    // A redraw keeps the cursor in the answer box of the same question.
    const a = document.activeElement;
    const typing = a && a.tagName === 'TEXTAREA' ? { id: curId, start: a.selectionStart, end: a.selectionEnd } : null;
    draw();
    const ta = typing && typing.id === curId ? root.querySelector('textarea') : null;
    if (ta && !ta.disabled) { ta.focus(); ta.setSelectionRange(typing.start, typing.end); }
  }

  function draw() {
    root.textContent = '';
    if (data.error) { root.append(el('div', 'err', 'Could not read the decision file: ' + data.error)); return; }
    const sect = el('details', 'sect');
    sect.open = sectOpen;
    sect.append(el('summary', null, `Open decisions (${data.open.length})`));
    sect.addEventListener('toggle', () => { sectOpen = sect.open; });
    root.append(sect);
    if (data.truncated) root.append(el('div', 'empty', 'The decision file is large: showing its last ' + Math.round(data.truncated.read / 1048576) + ' MB.'));
    if (!data.open.length) sect.append(el('div', 'empty', data.file ? 'Nothing is waiting on you.' : 'No decision file is set.'));
    else {
      // Stay on the same decision when the list changes; fall back to the nearest index.
      const keep = data.open.findIndex(d => d.id === curId);
      idx = keep >= 0 ? keep : Math.min(idx, data.open.length - 1);
      curId = data.open[idx].id;
      const nav = el('div', 'nav');
      const prev = el('button', 'btn', '‹ Previous'), next = el('button', 'btn', 'Next ›');
      prev.disabled = idx === 0; next.disabled = idx === data.open.length - 1;
      prev.onclick = () => { idx--; curId = data.open[idx].id; render(); };
      next.onclick = () => { idx++; curId = data.open[idx].id; render(); };
      nav.append(prev, el('span', 'count', `${idx + 1} of ${data.open.length}`), next);
      const heading = new Set(data.open.map(groupKey)).size >= 2;   // a heading only when two or more sources are shown
      sect.append(nav, card(data.open[idx], idx, data.open.length, heading));
    }
    const late = data.done.filter(d => d.delivery && d.delivery.late).length;
    if (late) root.append(el('div', 'lateline', late === 1 ? '1 answer not read yet' : late + ' answers not read yet'));
    if (data.done.length) {
      const det = el('details', 'done');
      det.open = doneOpen;
      det.addEventListener('toggle', () => { if (det.isConnected) doneOpen = det.open; });
      det.append(el('summary', null, `Answered or acted on (${data.done.length})`));
      data.done.slice(0, 30).forEach(d => {
        const r = el('div', 'row');
        r.append(el('div', 'q', d.question), el('div', 'a', (d.state === 'acted' ? 'Acted on' : 'Answered') + (d.answer ? ': ' + d.answer : '')));
        const dl = delivery(d); if (dl) r.append(dl);
        det.append(r);
      });
      root.append(det);
    }
  }

  window.addEventListener('message', e => {
    const m = e.data; if (!m) return;
    if (m.type === 'data') {
      const key = JSON.stringify(m);
      if (key === lastKey) return;
      lastKey = key;
      data = { open: m.open || [], done: m.done || [], error: m.error || null, file: m.file || '', dk: m.dk || '', truncated: m.truncated || null };
      const ids = new Set(data.open.map(d => d.id));
      if (data.open.some(d => !prevIds.has(d.id))) sectOpen = true;    // a new question: open the section
      if (!data.open.length) sectOpen = false;                          // the last one was answered: collapse it
      prevIds = ids;
      render();
    }
    if (m.type === 'result') {
      sending.delete(m.id);
      notes.set(m.id, m.saved ? 'Recorded.' : 'NOT recorded: ' + m.message);
      if (m.saved) drafts.delete(m.id);
      render();
    }
  });
  // VS Code forwards keys from this page to its key bindings. Alt+Shift keys typed in the answer box stay in the box.
  document.addEventListener('keydown', e => { if (e.altKey && e.shiftKey && e.target && e.target.tagName === 'TEXTAREA') e.stopPropagation(); });
  vscode.postMessage({ type: 'ready' });
})();
