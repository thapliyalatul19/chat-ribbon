// Feature 2 (webview part): the search box and the time on every prompt. Depends on media/hp-core.js only (and the
// #filter input in the rail header). Pure helpers are exported for node tests.
(function (root) {
  const words = q => String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  // Every word must appear in the prompt, or in the reply (final reply and each text of the turn).
  function matches(p, q) {
    const ws = words(q);
    if (!ws.length) return true;
    const hay = [p.text, p.reply].concat((p.segments || []).filter(s => s.type === 'text').map(s => s.text)).join('\n').toLowerCase();
    return ws.every(w => hay.includes(w));
  }

  // Today: the time. Any other day: date and time. The tooltip always has the whole local date and time.
  function stamp(ts, now) {
    if (!ts) return { text: '', title: '' };
    const d = new Date(ts), n = now ? new Date(now) : new Date();
    if (Number.isNaN(d.getTime())) return { text: '', title: '' };
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const title = d.toLocaleString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
    if (d.toDateString() === n.toDateString()) return { text: t, title };
    const dateOpts = d.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' };
    return { text: d.toLocaleDateString([], dateOpts) + ' ' + t, title };
  }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const stampHtml = (ts, now) => { const s = stamp(ts, now); return s.text ? `<span class="when" title="${esc(s.title)}">${esc(s.text)}</span>` : ''; };

  // ---- DOM: wrap hits in <mark class="hit"> (after the page is patched, so an unchanged turn never keeps a stale mark) ----
  function unmark(el) {
    const ms = el.querySelectorAll('mark.hit');
    if (!ms.length) return;
    ms.forEach(m => { m.replaceWith(document.createTextNode(m.textContent)); });
    el.normalize();
  }
  function mark(el, ws) {
    if (!ws.length) return 0;
    const re = new RegExp(ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
    const todo = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement && n.parentElement.closest('script,style,mark,button,.det') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    while (walk.nextNode()) todo.push(walk.currentNode);
    let count = 0;
    for (const node of todo) {
      const txt = node.nodeValue; re.lastIndex = 0;
      if (!re.test(txt)) continue;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment(); let last = 0, m;
      while ((m = re.exec(txt))) {
        if (m.index > last) frag.append(txt.slice(last, m.index));
        const mk = document.createElement('mark'); mk.className = 'hit'; mk.textContent = m[0]; frag.append(mk); count++;
        last = m.index + m[0].length;
      }
      if (last < txt.length) frag.append(txt.slice(last));
      node.replaceWith(frag);
    }
    return count;
  }

  const api = { words, matches, stamp, stampHtml, mark, unmark };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (root.HP && typeof document !== 'undefined') {
    let cur = 0, lastQuery = null;
    const counter = () => {
      let c = document.getElementById('hits');
      if (!c) { c = document.createElement('span'); c.id = 'hits'; c.className = 'hits'; c.setAttribute('aria-live', 'polite'); const f = document.getElementById('filter'); if (f) f.after(c); }
      return c;
    };
    const turns = () => [...document.querySelectorAll('#rail .turn')];
    function show(i, scroll) {
      const ts = turns();
      ts.forEach(t => t.classList.remove('hitcur'));
      if (!ts.length) return;
      cur = ((i % ts.length) + ts.length) % ts.length;
      const t = ts[cur]; t.classList.add('hitcur');
      counter().textContent = `${cur + 1} of ${ts.length}`;
      if (scroll) t.scrollIntoView({ block: 'center' });
    }
    root.HP.register({
      matches: (p, q) => matches(p, q),
      stamp: p => stampHtml(p.ts),
      afterRender(c) {
        const q = c.filter(), rail = document.getElementById('rail');
        unmark(rail);
        const c0 = counter();
        if (!words(q).length) { c0.textContent = ''; lastQuery = ''; rail.querySelectorAll('.hitcur').forEach(t => t.classList.remove('hitcur')); return; }
        mark(rail, words(q));
        const ts = turns();
        if (!ts.length) { c0.textContent = '0 of 0'; lastQuery = q; return; }
        if (q !== lastQuery) { lastQuery = q; show(0, true); } else show(Math.min(cur, ts.length - 1), false);
      },
    });
    const f = document.getElementById('filter');
    if (f) f.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (turns().length) show(cur + (e.shiftKey ? -1 : 1), true); }
      else if (e.key === 'Escape' && f.value) { e.preventDefault(); root.HP.ctx.setFilter(''); }
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
