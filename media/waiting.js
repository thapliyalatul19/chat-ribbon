// Chats waiting on you: renders what the host posts. Text is set with textContent, never as HTML. No network.
(function () {
  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');
  let rows = [], note = '', incomplete = 0;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function render() {
    root.textContent = '';
    if (!rows.length) root.append(el('div', 'empty', 'No chat is waiting on you.'));
    for (const r of rows) {
      const b = el('button', 'row'); b.type = 'button'; b.dataset.id = r.id; b.title = r.full || r.question;
      const top = el('div', 'top');
      top.append(el('span', 'proj', r.project), r.old ? el('span', 'age old', r.ageLabel || 'waiting ' + r.waited) : el('span', 'age', 'waited ' + r.waited));
      b.append(top, el('div', 'kind', r.kind === 'ask' ? 'Answer requested' : 'Possible question'), el('div', 'q', r.question));
      if (r.kind === 'permission') b.querySelector('.kind').textContent = r.confirmed ? 'Waiting for permission' : 'May be waiting for permission (or running a long tool)';
      b.onclick = () => vscode.postMessage({ type: 'open', id: r.id });
      root.append(b);
    }
    if (incomplete) root.append(el('div', 'note', incomplete + (incomplete === 1 ? ' chat was' : ' chats were') + ' not fully checked (too large to read within the limit).'));
    if (note) root.append(el('div', 'note', note));
  }

  window.addEventListener('message', e => {
    const m = e.data; if (!m) return;
    if (m.type === 'data') { rows = m.rows || []; incomplete = Number(m.incomplete) || 0; render(); }
    if (m.type === 'note') { note = m.text || ''; render(); }
  });
  vscode.postMessage({ type: 'ready' });
})();
