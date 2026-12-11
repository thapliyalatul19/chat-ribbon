// Open decisions view: one question at a time as a whole card, option buttons, your own answer box.
// Renders what extension.js posts; makes no network requests. Text is set with textContent, never as HTML.
(function () {
  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');
  let data = { open: [], done: [], error: null, file: '', dk: '', truncated: null, sources: null };
  let idx = 0;
  let curId = null;
  const notes = new Map();   // decision id -> the result of the last answer click
  const sending = new Set();
  const drafts = new Map();  // decision id -> text typed so far
  // A card that was just answered or run. Kept by row id so a list from the host that still holds the row does not draw it unanswered again.
  // id -> { row, index, label, chosen, time, done }; a card folds 2 s after the host says it worked, and a failure removes the entry.
  const pending = new Map();
  const folded = new Set();  // ids of rows folded away that the host list may still hold for a moment
  const steps = new Map();   // step row id -> { running, lines: [], failed, done }
  const FOLD_MS = 2000;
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

  const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // The card changes before the host has answered: the clicked option is marked, the buttons are off, the header says what was answered.
  function send(id, text, label) {
    const t = String(text || '').trim();
    if (!t || sending.has(id)) return;
    const row = data.open.find(d => d.id === id);
    const opt = row && row.options.find(o => o.key === t);
    sending.add(id); notes.set(id, 'Saving…');
    pending.set(id, { row, index: Math.max(0, data.open.findIndex(d => d.id === id)), label: label || (opt ? opt.label : t), chosen: opt ? opt.key : null, time: nowTime(), done: false });
    vscode.postMessage({ type: 'answer', id, text: t, dk: data.dk || '' });
    render();
  }

  // The host said the row is done: fold the card 2 s later.
  function foldLater(id) {
    const p = pending.get(id); if (p) p.done = true;
    setTimeout(() => { pending.delete(id); steps.delete(id); folded.add(id); if (!shown().length) sectOpen = false; render(); }, FOLD_MS);
  }

  // The rows shown: the host's open rows, plus a row the host already dropped while its card is still showing its answer.
  function shown() {
    const list = data.open.filter(d => !folded.has(d.id));
    for (const [id, p] of pending) if (p.row && !list.some(d => d.id === id) && !folded.has(id)) list.splice(Math.min(p.index, list.length), 0, p.row);
    return list;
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
    const pend = pending.get(d.id), st = steps.get(d.id);
    if (pend) head.append(el('span', 'qicon', '✓'), el('span', 'asker answered', 'Answered: ' + pend.label + (pend.time ? ' ' + pend.time : '')));
    else if (st && st.done) head.append(el('span', 'qicon', '✓'), el('span', 'asker answered', 'Done ' + st.done));
    else {
      head.append(el('span', 'qicon', d.kind === 'step' ? '▶' : '?'), el('span', 'asker', askerText(d, heading) || (d.kind === 'step' ? 'A step for you' : 'A question for you')));
      if (d.asked_at) head.append(el('span', 'when', 'asked ' + when(d.asked_at)));
    }
    c.append(head);
    if (d.kind === 'step' && d.step) { c.append(...stepBody(d, st)); return c; }
    c.append(el('div', 'question', d.question));
    if (d.blocks) c.append(el('div', 'blocks', 'Blocks: ' + d.blocks));
    const busy = sending.has(d.id) || !!pend;
    if (d.options.length) {
      const box = el('div', 'opts');
      d.options.forEach(o => {
        const b = el('button', 'opt' + (o.recommended ? ' rec' : '') + (pend && pend.chosen === o.key ? ' chosen' : ''), (o.recommended ? '★ ' : '') + o.label);
        b.disabled = busy; b.title = o.recommended ? 'Recommended' : '';
        b.onclick = () => send(d.id, o.key, o.label);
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

  // A step the reader must run: what it is, what they will see, where the file is, and RUN / Skip when the source can do them.
  // The page only names the row; the host reads the path itself and the source runs it.
  function stepBody(d, st) {
    const s = d.step, out = [];
    const done = !!(st && st.done);
    out.push(el('div', 'question', s.title));
    if (s.why) out.push(el('div', 'why', s.why));
    if (s.onScreen) out.push(el('div', 'onscreen', 'What you will see: ' + s.onScreen));
    const f = el('div', 'stepfile');
    f.append(el('span', 'path', s.file));
    if (/^([A-Za-z]:[\\/]|\\\\|\/)/.test(String(s.file))) {
      const a = el('a', 'showfile', 'Show file'); a.href = '#'; a.setAttribute('role', 'button');
      a.onclick = e => { e.preventDefault(); vscode.postMessage({ type: 'showFile', id: d.id }); };
      f.append(' ', a);
    }
    out.push(f);
    const sha = el('div', 'sha', 'sha256 ' + String(s.sha256).slice(0, 12)); sha.title = String(s.sha256);
    out.push(sha);
    if (s.elevated) out.push(el('div', 'elevated', 'Needs admin (a Windows prompt will appear)'));
    const running = !!(st && st.running);
    if (!done && (d.canRun === true || d.canSkip === true)) {
      const row = el('div', 'dk');
      if (d.canRun === true) {
        const b = el('button', 'primary run', 'RUN'); b.disabled = running;
        b.onclick = () => {
          steps.set(d.id, { running: true, lines: [], failed: '', done: '' });
          vscode.postMessage({ type: 'run', id: d.id });
          render();
        };
        row.append(b);
      }
      if (d.canSkip === true) {
        const b = el('button', 'btn skip', 'Skip for now'); b.disabled = running;
        b.onclick = () => vscode.postMessage({ type: 'skip', id: d.id });
        row.append(b);
      }
      out.push(row);
    }
    if (st && st.lines.length) out.push(el('pre', 'steplog', st.lines.join('\n')));
    if (st && st.failed) out.push(el('div', 'note failed', 'Failed: ' + st.failed));
    out.push(el('div', 'note', notes.get(d.id) || ''));
    return out;
  }

  function render() {
    // A redraw keeps the cursor in the answer box of the same question.
    const a = document.activeElement;
    const typing = a && a.tagName === 'TEXTAREA' ? { id: curId, start: a.selectionStart, end: a.selectionEnd } : null;
    draw();
    const ta = typing && typing.id === curId ? root.querySelector('textarea') : null;
    if (ta && !ta.disabled) { ta.focus(); ta.setSelectionRange(typing.start, typing.end); }
  }

  // The working sources are named; with none, the old text (no decision file is set).
  function emptyText() {
    if (Array.isArray(data.sources)) return data.sources.length ? 'Nothing is waiting on you (' + data.sources.map(x => x.label).join(', ') + ').' : 'No decision file is set.';
    return data.file ? 'Nothing is waiting on you.' : 'No decision file is set.';
  }

  function draw() {
    root.textContent = '';
    if (data.error) { root.append(el('div', 'err', 'Could not read the decision file: ' + data.error)); return; }
    const sect = el('details', 'sect');
    sect.open = sectOpen;
    const list = shown();
    sect.append(el('summary', null, `Open decisions (${list.length})`));
    sect.addEventListener('toggle', () => { sectOpen = sect.open; });
    root.append(sect);
    if (data.truncated) root.append(el('div', 'empty', 'The decision file is large: showing its last ' + Math.round(data.truncated.read / 1048576) + ' MB.'));
    if (!list.length) sect.append(el('div', 'empty', emptyText()));
    else {
      // Stay on the same decision when the list changes; fall back to the nearest index.
      const keep = list.findIndex(d => d.id === curId);
      idx = keep >= 0 ? keep : Math.min(idx, list.length - 1);
      curId = list[idx].id;
      const nav = el('div', 'nav');
      const prev = el('button', 'btn', '‹ Previous'), next = el('button', 'btn', 'Next ›');
      prev.disabled = idx === 0; next.disabled = idx === list.length - 1;
      prev.onclick = () => { idx--; curId = list[idx].id; render(); };
      next.onclick = () => { idx++; curId = list[idx].id; render(); };
      nav.append(prev, el('span', 'count', `${idx + 1} of ${list.length}`), next);
      const heading = new Set(list.map(groupKey)).size >= 2;   // a heading only when two or more sources are shown
      sect.append(nav, card(list[idx], idx, list.length, heading));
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
      data = { open: m.open || [], done: m.done || [], error: m.error || null, file: m.file || '', dk: m.dk || '', truncated: m.truncated || null, sources: Array.isArray(m.sources) ? m.sources : null };
      for (const id of [...folded]) if (!data.open.some(d => d.id === id)) folded.delete(id);   // the host has dropped it: forget the fold
      const ids = new Set(data.open.map(d => d.id));
      if (data.open.some(d => !prevIds.has(d.id) && !folded.has(d.id))) sectOpen = true;    // a new question: open the section
      if (!data.open.length) sectOpen = false;                          // the last one was answered: collapse it
      if (pending.size) sectOpen = true;                                // ... but not while a card still shows its answer
      prevIds = ids;
      render();
    }
    if (m.type === 'result') {
      sending.delete(m.id);
      const saved = m.saved === true || m.ok === true;
      notes.set(m.id, saved ? 'Recorded.' : 'NOT recorded: ' + m.message);
      if (saved) { drafts.delete(m.id); if (pending.has(m.id)) foldLater(m.id); }
      else pending.delete(m.id);                 // undo the marking: the buttons are on again and the message shows
      render();
    }
    // The source runs a step: each line it reports, then the end.
    if (m.type === 'stepLine' && typeof m.id === 'string' && steps.has(m.id)) {
      const st = steps.get(m.id);
      st.lines.push(String(m.line == null ? '' : m.line).slice(0, 500));
      if (st.lines.length > 20) st.lines.splice(0, st.lines.length - 20);
      render();
    }
    if (m.type === 'stepResult' && typeof m.id === 'string' && steps.has(m.id)) {
      const st = steps.get(m.id);
      st.running = false;
      if (m.ok === true) { st.done = nowTime(); foldLater(m.id); }
      else st.failed = String(m.lastLine || 'the step did not finish');
      render();
    }
  });
  // VS Code forwards keys from this page to its key bindings. Alt+Shift keys typed in the answer box stay in the box.
  document.addEventListener('keydown', e => { if (e.altKey && e.shiftKey && e.target && e.target.tagName === 'TEXTAREA') e.stopPropagation(); });
  vscode.postMessage({ type: 'ready' });
})();
