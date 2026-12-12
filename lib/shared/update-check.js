// Shared copy: this file is used unchanged by several extensions. Change it in one place only, then
// refresh update-check.sha256 beside it (a test fails when the two differ).
'use strict';
const nodeFs = require('fs');
const path = require('path');

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function parse(v) {
  const m = VERSION.exec(String(v));
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], tag: m[4] || '' } : null;
}

/** Negative, 0 or positive. Numeric parts first; with equal numbers a tagged version is lower than a plain one. */
function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a.n[i] !== b.n[i]) return a.n[i] - b.n[i];
  if (a.tag === b.tag) return 0;
  if (!a.tag) return 1;
  if (!b.tag) return -1;
  return a.tag < b.tag ? -1 : 1;
}

function createUpdateCheck(opts) {
  const fs = opts.fs || nodeFs;
  const log = typeof opts.log === 'function' ? opts.log : () => undefined;
  const current = parse(opts.currentVersion);
  const prefix = String(opts.name) + '-';
  let running = null;

  function scan() {
    try {
      const folder = opts.folder;
      if (!current || typeof folder !== 'string' || !folder) return null;
      let best = null;
      for (const file of fs.readdirSync(folder)) {
        if (typeof file !== 'string' || !file.startsWith(prefix) || !file.endsWith('.vsix')) continue;
        const text = file.slice(prefix.length, file.length - 5);
        const v = parse(text);
        if (!v || (v.tag && !opts.allowPrerelease) || compare(v, current) <= 0) continue;
        if (!best || compare(v, best.v) > 0) best = { v, version: text, file: path.join(folder, file) };
      }
      return best ? { version: best.version, file: best.file } : null;
    } catch (e) {
      return null;
    }
  }

  async function run() {
    const found = scan();
    if (!found) return { ok: false, message: 'No newer build.' };
    if (!fs.existsSync(found.file)) return { ok: false, message: 'The build file is gone: ' + found.file };
    try {
      await opts.install(found.file);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      log('update install failed: ' + message);
      return { ok: false, message };
    }
    try {
      await opts.reload();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      log('reload failed: ' + message);
      return { ok: false, message };
    }
    return { ok: true, message: 'Installed ' + found.version + '.' };
  }

  function apply() {
    if (running) return running;
    running = run().finally(() => { running = null; });
    return running;
  }

  return { scan, apply, dispose() { /* nothing is held open */ } };
}

module.exports = { createUpdateCheck };
