// B4 navigation safety (no generic paste unless the destination is positively the targeted chat): a blocker an independent re-check found only partly fixed in the first safety round. Each case was run RED on the earlier code before its fix. Fixtures: invented names under the temp folder.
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-'));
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
  // ================= B4: no paste unless the destination is positively the targeted chat =================
  await t('B4', async () => {
    const mk = (tabs = [{ label: 'Chat X' }]) => {
      const h = fake.start({ chatTab: true });
      const g = h.vscode.window.tabGroups;
      const list = tabs.map(x => ({ label: x.label, input: new h.vscode.TabInputWebview(x.type || CHAT) }));
      g.activeTabGroup.tabs = list; g.activeTabGroup.activeTab = list[0];
      return h;
    };
    let h = mk();
    let r = await actions.jump(h.vscode, 'needle off', () => {}, { expectLabel: 'Chat X' });
    ok('B4 the paste is off unless the user turned it on: nothing pasted, the status bar says why', !pasted(h) && r.ok === false && h.log.status.some(s => /off|turned on|setting/i.test(s)), { r, status: h.log.status });
    ok('B4 and nothing was written to the clipboard', h.log.clipboard.length === 0, h.log.clipboard);
    h.dispose();

    h = mk([{ label: 'Chat X' }, { label: 'Chat X' }]);
    r = await actions.jump(h.vscode, 'needle dup', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 two chat tabs with the same label: no positive identity, nothing pasted', !pasted(h) && r.ok === false, r);
    h.dispose();

    h = mk([{ label: '' }]);
    r = await actions.jump(h.vscode, 'needle empty', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 a chat tab with no label: nothing pasted', !pasted(h) && r.ok === false, r);
    h.dispose();

    h = mk([{ label: 'Chat X' }]);
    r = await actions.jump(h.vscode, 'needle nolabel', () => {}, { allowPaste: true });
    ok('B4 the ribbon names no chat to target: nothing pasted', !pasted(h) && r.ok === false, r);
    h.dispose();

    h = mk([{ label: 'Chat X' }]);
    h.commands.set('editor.action.webvieweditor.showFind', async () => {          // a second tab with the same label appears
      const g = h.vscode.window.tabGroups.activeTabGroup;
      g.tabs = g.tabs.concat([{ label: 'Chat X', input: new h.vscode.TabInputWebview(CHAT) }]);
    });
    r = await actions.jump(h.vscode, 'needle late', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 a second tab with the same label appears just before the paste: nothing pasted, clipboard put back', !pasted(h) && r.ok === false && h.clipboardNow() === 'what was on the clipboard', { r, clip: h.clipboardNow() });
    h.dispose();

    // 0.3.8: another program writes the clipboard between the copy and the paste (seen on the walk PC 12-15): nothing is pasted.
    h = mk([{ label: 'Chat X' }]);
    h.commands.set('editor.action.webvieweditor.showFind', async () => { await h.vscode.env.clipboard.writeText('text another program copied'); });
    r = await actions.jump(h.vscode, 'needle raced', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 the clipboard changes before the paste: nothing pasted, the status bar says why', !pasted(h) && r.ok === false && h.log.status.some(s => /clipboard/i.test(s)), { r, status: h.log.status });
    ok('B4 and the other program\'s text stays on the clipboard', h.clipboardNow() === 'text another program copied', h.clipboardNow());
    h.dispose();

    h = mk([{ label: 'Chat X' }]);
    r = await actions.jump(h.vscode, 'needle good', () => {}, { expectLabel: 'Chat X', allowPaste: true });
    ok('B4 one chat tab, matching label, paste turned on: it still works', pasted(h) && r.ok === true, r);
    h.dispose();

    const prop = require('../package.json').contributes.configuration.properties['chatRibbon.scrollChatByPaste'];
    ok('B4 the setting exists, is ON by default (owner decision 2026-12-17, 0.3.15) and is machine scope', !!prop && prop.default === true && prop.scope === 'machine', prop);
    h = fake.start({ chatTab: true, settings: { 'chatRibbon.scrollChatByPaste': undefined } });
    ok('B4 with no user value the default applies (on); a workspace file is never read for it (user-only setting)', require('../lib/config').getSetting(h.vscode, 'scrollChatByPaste') === true);
    h.dispose();
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
