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
    if (scrollIt) root.HP.scrollBelow(t);
  }
  const mod = {
    onMessage(m, c) {
      if (m.type !== 'select') return false;
      sel = m.index; const l = c && c.last(); if (l) l.sel = sel;   // a later redraw must not bring back the old selection
      apply(true); return true;
    },
    afterRender(c) { const l = c.last(); if (l && l.sel !== undefined && l.sel !== sel) sel = l.sel; apply(false); },
    onClick(e, c) {
      if (e.target.closest('button, a, input, select, .pill, [data-act]')) return false;
      const t = e.target.closest('#rail .turn');
      if (!t) return false;
      sel = +t.dataset.i; const l = c.last(); if (l) l.sel = sel; apply(false); c.post({ type: 'navSelect', index: sel }); return false;
    },
    // VS Code does not count the ribbon as the focused view while the cursor is inside this page, so the key bindings of
    // package.json cannot fire here. The page handles its own keys and stops them, so nothing moves twice.
    onKey(e, c) {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return false;
      const op = e.code === 'KeyG' ? 'goto' : { ArrowDown: 'next', ArrowUp: 'prev', Home: 'first', End: 'last' }[e['key']];
      if (!op) return false;
      // In the Search box or the session list these keys keep their own meaning, and are not passed on to VS Code either.
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) { e.stopPropagation(); return true; }
      e.preventDefault(); e.stopPropagation(); c.post({ type: 'navKey', op });
      return true;
    },
    selected: () => sel,
  };
  if (root.HP) root.HP.register(mod);
})(typeof window !== 'undefined' ? window : globalThis);
