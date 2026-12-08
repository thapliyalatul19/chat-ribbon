// Feature 1 (webview part): shows which prompt is selected (the host decides; it also scrolls the chat). A click on a
// turn selects it. Depends on media/hp-core.js only.
(function (root) {
  let sel = null;
  function apply(scrollIt) {
    const rail = document.getElementById('rail');
    if (!rail) return;
    rail.querySelectorAll('.turn.sel').forEach(t => { if (String(t.dataset.i) !== String(sel)) t.classList.remove('sel'); });
    if (sel == null) return;
    const t = rail.querySelector(`.turn[data-i="${sel}"]`);
    if (!t) return;
    t.classList.add('sel');
    if (scrollIt) t.scrollIntoView({ block: 'center' });
  }
  const mod = {
    onMessage(m) { if (m.type !== 'select') return false; sel = m.index; apply(true); return true; },
    afterRender(c) { const l = c.last(); if (l && l.sel !== undefined && l.sel !== sel) sel = l.sel; apply(false); },
    onClick(e, c) {
      if (e.target.closest('button, a, input, select, .pill, [data-act]')) return false;
      const t = e.target.closest('#rail .turn');
      if (!t) return false;
      sel = +t.dataset.i; apply(false); c.post({ type: 'navSelect', index: sel }); return false;
    },
    selected: () => sel,
  };
  if (root.HP) root.HP.register(mod);
})(typeof window !== 'undefined' ? window : globalThis);
