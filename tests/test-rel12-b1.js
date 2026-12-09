// REL12 (B1 filesystem containment): a blocker the independent re-check (SOL-RECHECK-RIBBON-20261208) found only partly fixed. Each case was run RED on cb13467 before its fix. Fixtures: invented names under the temp folder.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const rail = require('../lib/rail');
const waiting = require('../lib/waiting');
const state = require('../lib/session-state');
const safefs = require('../lib/safefs');
const actions = require('../lib/actions');
const fake = require('./fake-vscode');

let passed = 0, failed = 0;
const ok = (what, cond, got) => { if (cond) { passed++; console.log('ok   ' + what); } else { failed++; console.log('FAIL ' + what + (got !== undefined ? '\n       got ' + JSON.stringify(got).slice(0, 300) : '')); } };
async function t(what, fn) { try { await fn(); } catch (e) { failed++; console.log('FAIL ' + what + '\n       threw ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); } }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-rel12-'));
const MIN = 60000, MiB = 1048576;
const iso = ms => new Date(ms).toISOString();
const U = (ms, text) => ({ type: 'user', timestamp: iso(ms), message: { role: 'user', content: text } });
const A = (ms, text) => ({ type: 'assistant', timestamp: iso(ms), message: { role: 'assistant', content: [{ type: 'text', text }] } });
const UUID = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
function countReads(fn) {
  const o = { rs: fs.readSync, rf: fs.readFileSync };
  let bytes = 0;
  fs.readSync = function (...a) { const r = o.rs.apply(this, a); bytes += r; return r; };
  fs.readFileSync = function (...a) { const r = o.rf.apply(this, a); bytes += r.length; return r; };
  try { return { value: fn(), bytes: () => bytes }; } finally { fs.readSync = o.rs; fs.readFileSync = o.rf; }
}
const pasted = h => h.log.commands.some(c => c.id === 'editor.action.clipboardPasteAction');
const CHAT = 'mainThreadWebview-claudeVSCodePanel';

(async () => {
  // ================= B1: containment =================
  await t('B1', async () => {
    const base = path.join(tmp, 'b1'); const projects = path.join(base, 'projects'), dir = path.join(projects, 'p1'), outside = path.join(base, 'outside');
    fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(outside, { recursive: true });
    const f = path.join(dir, UUID(1) + '.jsonl'); fs.writeFileSync(f, JSON.stringify(U(Date.now(), 'hello')) + '\n');
    const o = path.join(outside, 'secret.jsonl'); fs.writeFileSync(o, JSON.stringify(U(Date.now(), 'SECRET')) + '\n');
    // 1. distinctChats has no way to read without a projects root
    const hits = [{ file: f, mtime: 2 }, { file: o, mtime: 1 }];
    const rd = countReads(() => state.distinctChats(hits));
    ok('B1 distinctChats without a projects root reads nothing', rd.bytes() === 0, rd.bytes());
    const src = fs.readFileSync(path.join(__dirname, '..', 'extension.js'), 'utf8');
    const calls = [...src.matchAll(/distinctChats\(([^\n]*)\)/g)].map(m => m[1]);
    ok('B1 every distinctChats call in the extension passes the projects root', calls.length >= 2 && calls.every(c => /projectsRoot\(\)/.test(c)), calls);
    // 2. open first, then verify the opened file again: a path that is swapped to point outside after the open is refused
    const realSync = fs.realpathSync; let n = 0;
    fs.realpathSync = Object.assign(function (p, ...a) { const r = realSync.call(this, p, ...a); if (String(p) === f && ++n > 1) return o; return r; }, realSync);
    let err = null; try { safefs.readTail(f, { root: projects }); } catch (e) { err = e; } finally { fs.realpathSync = realSync; }
    ok('B1 the path is checked again after the open: a swap to outside is refused', !!err && err.code === 'EOUTSIDE', err && err.code);
    // 3. a project folder that is itself a link is refused even when it points inside the root (junction / dir symlink)
    const real2 = path.join(projects, 'p2'); fs.mkdirSync(real2);
    fs.writeFileSync(path.join(real2, UUID(2) + '.jsonl'), JSON.stringify(U(Date.now(), 'x')) + '\n');
    const link = path.join(projects, 'linked-p2');
    let linked = true; try { fs.symlinkSync(real2, link, 'junction'); } catch { linked = false; }
    if (linked) {
      ok('B1 a project folder that is a link (even to a folder inside the root) is not listed', rail.listSessions([link], 10, projects).length === 0 && !safefs.dirInside(link, projects));
      const sc = new waiting.Scanner({ root: projects, now: Date.now, minIntervalMs: 0 }); sc.scan(true);
      ok('B1 and not scanned for waiting chats', sc.stats.files === 2, sc.stats.files);
    } else console.log('SKIP B1 junction (cannot create here)');
    // 4. macOS: the compare is exact unless the folder is really case-insensitive (real paths come from the file system)
    ok('B1 only Windows assumes a case-insensitive disk (macOS compares exactly)', safefs.foldFor('darwin', '/A/b') === '/A/b' && safefs.foldFor('linux', '/A/b') === '/A/b' && safefs.foldFor('win32', 'C:\A') === 'c:\a');
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
