// Feature 4 (webview part): a collapsed "Details" block on each prompt card: how long the turn took, how it ended,
// tools used with counts, files edited or written. One click or the Right-arrow key opens it; Left closes it.
// Depends on media/hp-core.js only. Text is set as escaped text. Pure helpers are exported for node tests.
(function (root) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const END = { answered: 'answered', question: 'asked you a question', interrupted: 'interrupted', error: 'ended in an error', running: 'still running' };

  function duration(ms) {
    if (ms == null) return 'unknown';
    const s = Math.round(ms / 1000);
    if (s < 1) return 'under a second';
    if (s < 60) return s + ' s';
    const m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return m + ' min' + (r ? ' ' + r + ' s' : '');
    return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
  }

  function html(p) {
    const d = p.details;
    if (!d) return '';
    const tools = d.tools.length ? d.tools.map(([n, c]) => `${esc(n)} ×${c}`).join(', ') : 'none';
    const files = d.files.length
      ? `<ul class="detfiles">${d.files.map(f => `<li class="${esc(f.op)}"><span class="op">${esc(f.op)}</span> <span class="fp" title="${esc(f.path)}">${esc(f.path)}</span></li>`).join('')}</ul>`
      : '<span class="dim">none</span>';
    return `<div class="det" data-i="${p.index}"><button class="detbtn" data-act="det" data-i="${p.index}" aria-expanded="false" title="Show how long this took, how it ended, the tools and the files">▸ Details</button>` +
      `<div class="detbody" hidden><div><b>Took</b> ${esc(duration(d.durationMs))}</div><div><b>Ended</b> ${esc(END[d.end] || d.end)}</div>` +
      `<div><b>Tools</b> ${tools}</div><div><b>Files</b> ${files}</div></div></div>`;
  }

  const api = { duration, html, END };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (root.HP && typeof document !== 'undefined') {
    const open = new Set();   // prompt indexes the reader opened (kept across redraws)
    function set(det, on) {
      const b = det.querySelector('.detbtn'), body = det.querySelector('.detbody');
      if (!b || !body) return;
      body.hidden = !on; b.setAttribute('aria-expanded', on ? 'true' : 'false'); b.textContent = (on ? '▾ ' : '▸ ') + 'Details';
      on ? open.add(det.dataset.i) : open.delete(det.dataset.i);
    }
    root.HP.register({
      foot: p => html(p),
      afterRender() { document.querySelectorAll('#rail .det').forEach(d => { const on = open.has(d.dataset.i); if ((d.querySelector('.detbody').hidden) === on) set(d, on); }); },
      onClick(e) {
        const b = e.target.closest('button[data-act="det"]');
        if (!b) return false;
        const det = b.closest('.det'); set(det, det.querySelector('.detbody').hidden); return true;
      },
      onKey(e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return false;
        if (e.target.closest('input, textarea, select')) return false;
        const turn = e.target.closest('.turn') || document.querySelector('#rail .turn.sel');
        const det = turn && turn.querySelector('.det');
        if (!det) return false;
        set(det, e.key === 'ArrowRight'); e.preventDefault(); return true;
      },
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
