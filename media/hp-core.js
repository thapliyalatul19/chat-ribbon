// Tiny hook surface shared by the optional panel modules (nav, search, details). A module registers an object with any of
// these functions; media/rail.js calls them at fixed points. Modules never call each other.
//   stamp(p, c) -> html           the time line of a turn (first module that answers wins)
//   actions(p, c) -> html         extra buttons on a turn
//   foot(p, c) -> html            extra block at the end of a turn
//   matches(p, query) -> bool     does this turn pass the search box (first module that answers wins)
//   afterRender(c)                the page was patched
//   onMessage(m, c) -> bool       a message from the extension host (true = handled)
//   onClick(e, c) -> bool         a click anywhere (true = handled)
//   onKey(e, c) -> bool           a key press anywhere (true = handled)
(function (root) {
  const HP = root.HP = root.HP || {};
  const mods = HP.mods = HP.mods || [];
  HP.ctx = HP.ctx || {};
  HP.register = m => { mods.push(m); };
  HP.collect = (name, ...a) => mods.map(m => (m[name] ? m[name](...a) : '')).join('');
  HP.first = (name, ...a) => { for (const m of mods) if (m[name]) { const r = m[name](...a); if (r !== undefined && r !== null) return r; } return undefined; };
  HP.any = (name, ...a) => { let hit = false; for (const m of mods) if (m[name] && m[name](...a)) { hit = true; break; } return hit; };
  HP.each = (name, ...a) => { mods.forEach(m => { if (m[name]) m[name](...a); }); };
  if (typeof module !== 'undefined' && module.exports) module.exports = HP;
})(typeof window !== 'undefined' ? window : globalThis);
