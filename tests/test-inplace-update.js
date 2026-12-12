// The Update button swaps the core in this window: no reload, no restart of the extension host, chats keep running.
// s1 repeated swaps, s2 identical shell, s3 changed shell, s4 build not found, s5 new core throws, s6 add-ons survive, s7 no reload strings shipped.
// The real activate() runs on tests/fake-vscode.js; the "installed" builds are folders in a temp dir holding a small fake core.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const fake = require('./fake-vscode');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const SHELL = ['extension.js', 'lib/update-host.js', 'lib/api.js', 'lib/config.js', 'lib/shared/update-check.js', 'package.json'];
const PUBLISHER = 'thapliyalatul19', NAME = 'chat-ribbon';
const g = globalThis.__ribbonFake = { starts: 0, disposes: 0, views: [], timers: new Set(), started: [] };

// A fake core: counts start/dispose and holds one timer that dispose clears.
const fakeCore = (version, throws) => `'use strict';
const g = globalThis.__ribbonFake;
exports.start = host => {
  if (${throws ? 'true' : 'false'}) throw new Error('boom ${version}');
  g.starts++; g.started.push('${version}');
  const t = setInterval(() => {}, 100000); g.timers.add(t);
  let gone = false;
  return { providers: {}, viewAdded(id) { g.views.push('${version}:' + id); }, command() {}, hubChanged() {}, phrasesChanged() {},
    dispose() { if (gone) return; gone = true; g.disposes++; clearInterval(t); g.timers.delete(t); } };
};
`;

function copyShell(to, edit) {
  for (const f of SHELL) {
    const dst = path.join(to, f);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(root, f), dst);
  }
  if (edit) fs.appendFileSync(path.join(to, edit), '\n// changed in the new build\n');
}

// A parent folder as VS Code keeps installed extensions: the running build and the sibling builds installed later.
function world() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-inplace-'));
  const run = path.join(parent, `${PUBLISHER}.${NAME}-0.0.1`);
  copyShell(run);
  const updates = path.join(parent, 'updates'); fs.mkdirSync(updates);
  const add = (version, { edit, throws, none } = {}) => {
    fs.writeFileSync(path.join(updates, `${NAME}-${version}.vsix`), 'x');
    if (none) return null;
    const dir = path.join(parent, `${PUBLISHER}.${NAME}-${version}`);
    copyShell(dir, edit);
    fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'lib', 'core.js'), fakeCore(version, throws));
    return dir;
  };
  return { parent, run, updates, add };
}
const reset = () => { g.starts = 0; g.disposes = 0; g.views.length = 0; g.started.length = 0; };
const itemText = h => { const v = h.log.items.filter(i => i.visible); return v.length ? v[v.length - 1].text : null; };
const reloads = h => h.log.commands.filter(c => c.id === 'workbench.action.reloadWindow' || c.id === 'workbench.action.restartExtensionHost');

const sect = async fn => { try { await fn(); } catch (e) { fail++; console.log('FAIL  section stopped: ' + String(e && e.message || e).split('\n')[0]); } };
(async () => {
  // ---- s1: three swaps in a row ----
  await sect(async () => {
    const w = world(); const dirs = ['1.0.1', '1.0.2', '1.0.3'].map(v => w.add(v));
    const h = fake.start({ extensionPath: w.run });
    const first = h.shell.core(); let firstDisposed = 0; const od = first.dispose; first.dispose = () => { firstDisposed++; od.call(first); };
    reset();
    const before = { cmds: h.log.regCommands.length, provs: h.log.regProviders.length, items: h.log.items.length };
    const res = dirs.map((d, i) => h.shell.loadCore(d, '1.0.' + (i + 1)));
    ok('s1 three swaps all report ok', res.every(r => r.ok), JSON.stringify(res));
    ok('s1 start ran 4 times in all (the first core + 3 swaps), dispose 3 times', g.starts + 1 === 4 && g.disposes + firstDisposed === 3, `starts ${g.starts + 1}, disposes ${g.disposes + firstDisposed}`);
    ok('s1 the shell registered no command and no provider again', h.log.regCommands.length === before.cmds && h.log.regProviders.length === before.provs && new Set(h.log.regCommands).size === h.log.regCommands.length && h.log.regProviders.length === 3);
    ok('s1 one provider per view id, one registration per command id', ['chatRibbon.promptRail', 'chatRibbon.decisions', 'chatRibbon.waiting'].every(id => h.log.regProviders.filter(x => x === id).length === 1)
      && h.shell.commandIds.every(id => h.log.regCommands.filter(x => x === id).length === 1));
    ok('s1 no second status item appeared', h.log.items.length === before.items);
    ok('s1 exactly one fake-core timer is open now, and none after dispose', g.timers.size === 1 && (h.dispose(), g.timers.size === 0));
  });

  // ---- s2: identical shell -> no reload, text "Updated to x.y.z." ----
  await sect(async () => {
    const w = world(); w.add('9.9.9'); reset();
    const h = fake.start({ extensionPath: w.run, settings: { 'chatRibbon.update.folder': w.updates } });
    ok('s2 setup: the build is offered', h.log.contexts['chatRibbon.updateAvailable'] === true);
    let during = null; const orig = h.vscode.commands.executeCommand;
    h.vscode.commands.executeCommand = async (id, ...a) => { if (id === 'workbench.extensions.installExtension') during = itemText(h); return orig(id, ...a); };
    await h.run('chatRibbon.update');
    ok('s2 while installing the item says "Updating to 9.9.9..."', during === 'Updating to 9.9.9...', during);
    ok('s2 no reloadWindow and no restartExtensionHost was executed', reloads(h).length === 0 && h.log.commands.some(c => c.id === 'workbench.extensions.installExtension'));
    ok('s2 text "Updated to 9.9.9."', itemText(h) === 'Updated to 9.9.9.', itemText(h));
    ok('s2 the new core runs: liveVersion 9.9.9, fake core started once', h.shell.host.liveVersion === '9.9.9' && g.starts === 1);
    ok('s2 the check no longer offers 9.9.9', h.log.contexts['chatRibbon.updateAvailable'] === false);
    h.dispose();
    ok('s2 the 30 s text timer is cleared on dispose (item gone)', h.log.items.every(i => i.disposed || !i.visible));
  });

  // ---- s3: changed shell file -> core swapped anyway, notice says the rest starts next time ----
  await sect(async () => {
    const w = world(); w.add('9.9.9', { edit: 'lib/api.js' }); reset();
    const h = fake.start({ extensionPath: w.run, settings: { 'chatRibbon.update.folder': w.updates } });
    await h.run('chatRibbon.update');
    ok('s3 core swapped anyway', g.starts === 1 && h.shell.host.liveVersion === '9.9.9');
    ok('s3 text says some changes start the next time VS Code opens', itemText(h) === 'Updated to 9.9.9. Some changes start the next time VS Code opens.', itemText(h));
    ok('s3 no reload', reloads(h).length === 0);
    h.dispose();
  });
  await sect(async () => {
    const w = world(); const dir = w.add('9.9.9');
    const pj = path.join(dir, 'package.json'); const j = JSON.parse(fs.readFileSync(pj, 'utf8')); j.contributes.commands.push({ command: 'chatRibbon.extra', title: 'Extra' }); fs.writeFileSync(pj, JSON.stringify(j));
    const h = fake.start({ extensionPath: w.run, settings: { 'chatRibbon.update.folder': w.updates } });
    await h.run('chatRibbon.update');
    ok('s3 a changed package.json contributes block counts as a shell change too', /next time VS Code opens/.test(itemText(h) || ''), itemText(h));
    h.dispose();
  });

  // ---- s4: installed folder missing ----
  await sect(async () => {
    const w = world(); w.add('9.9.9', { none: true }); reset();
    const h = fake.start({ extensionPath: w.run, settings: { 'chatRibbon.update.folder': w.updates } });
    const first = h.shell.core();
    await h.run('chatRibbon.update');
    ok('s4 text "starts the next time VS Code opens", no swap, no reload', itemText(h) === 'Version 9.9.9 is installed and starts the next time VS Code opens.' && g.starts === 0 && h.shell.core() === first && reloads(h).length === 0, itemText(h));
    h.dispose();
  });

  // ---- s5: the new core throws in start ----
  await sect(async () => {
    const w = world(); w.add('9.9.8'); reset();
    const h = fake.start({ extensionPath: w.run, settings: { 'chatRibbon.update.folder': w.updates } });
    await h.run('chatRibbon.update');                 // 9.9.8 runs
    const good = h.shell.core();
    w.add('9.9.9', { throws: true });
    h.set('chatRibbon.update.folder', w.updates);
    let threw = null;
    try { await h.run('chatRibbon.update'); } catch (e) { threw = e; }
    ok('s5 no throw out of the click', !threw, threw && threw.message);
    ok('s5 the old core runs again (started a second time, liveVersion back to 9.9.8)', g.started.join() === '9.9.8,9.9.8' && h.shell.core() && h.shell.core() !== good && h.shell.host.liveVersion === '9.9.8', g.started.join());
    ok('s5 failure text shown', itemText(h) === 'Update to 9.9.9 failed to start: boom 9.9.9. The old version keeps running.' && h.log.warn.some(x => /failed to start: boom 9\.9\.9/.test(x.message)), itemText(h));
    ok('s5 the old core got the views again and no reload ran', reloads(h).length === 0 && g.timers.size === 1);
    h.dispose();
  });

  // ---- s6: add-ons survive swaps (decision source, phrase, listener) ----
  await sect(async () => {
    const w = world(); const dirs = ['2.0.1', '2.0.2', '2.0.3'].map(v => w.add(v));
    const h = fake.start({ extensionPath: w.run });
    const view = h.open('chatRibbon.promptRail');
    const before = view.webview.html;
    let rendered = 0;
    h.api.onDidRender(() => { rendered++; });
    h.api.registerDecisionSource({ id: 'addon-x', label: 'Add-on X', list: () => [], answer: () => ({ ok: true }) });
    h.api.registerQuestionPhrases(['shall we go']);
    dirs.forEach((d, i) => h.shell.loadCore(d, '2.0.' + (i + 1)));
    const real = h.withVscode(() => h.shell.loadCore(root, '2.0.4'));        // one swap to the real core: a fresh load of every module
    ok('s6 the swap to the real core worked', real.ok === true, JSON.stringify(real));
    ok('s6 the add-on decision source and phrase are still registered after 4 swaps', h.shell.host.hub.src.has('addon-x') && h.shell.host.phrases.size === 1);
    ok('s6 the open view was drawn again by the new core (new html, real provider holds it)', view.webview.html !== before && view.webview.html.length > 0 && h.shell.core().providers['chatRibbon.promptRail'].view === view);
    const n0 = rendered; h.shell.host.events.render('c', 1, 0);
    ok('s6 the add-on event listener still hears events', rendered === n0 + 1, rendered + ' vs ' + n0);
    h.dispose();
  });

  // ---- s8: the new core draws its pages from ITS folder, and uses the host's vscode api ----
  await sect(async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-inplace-'));
    const run = path.join(parent, PUBLISHER + '.' + NAME + '-0.0.1'); copyShell(run);
    const dir = path.join(parent, PUBLISHER + '.' + NAME + '-8.8.8');
    fs.cpSync(path.join(root, 'lib'), path.join(dir, 'lib'), { recursive: true });
    fs.cpSync(path.join(root, 'media'), path.join(dir, 'media'), { recursive: true });
    fs.copyFileSync(path.join(root, 'package.json'), path.join(dir, 'package.json'));
    const h = fake.start({ extensionPath: run });
    const views = ['chatRibbon.promptRail', 'chatRibbon.decisions', 'chatRibbon.waiting'].map(id => h.open(id));
    const r = h.withVscode(() => h.shell.loadCore(dir, '8.8.8'));
    ok('s8 the swap to a copy of the real core in its own folder worked', r.ok === true, JSON.stringify(r));
    const inNew = p => path.resolve(p).toLowerCase().startsWith(path.resolve(dir).toLowerCase());
    ok('s8 every redrawn view loads its scripts and styles from the new folder, never the old one',
      views.every(v => /file:\/\/\/[^"]*8\.8\.8[^"]*media/.test(v.webview.html) && !/0\.0\.1/.test(v.webview.html)), views.map(v => (v.webview.html.match(/src="([^"]*)"/) || [])[1]).join(' | '));
    ok('s8 localResourceRoots of every view is the new folder', views.every(v => v.webview.options && v.webview.options.localResourceRoots.every(u => inNew(u.fsPath))));
    h.dispose();

    // the core must use the vscode api the shell hands it, not its own require('vscode')
    const h2 = fake.start({});
    const rail2 = h2.open('chatRibbon.promptRail');
    const bad = h2.withVscode(() => h2.shell.loadCore(root, '8.8.9'), {});
    ok('s8 a core whose own require(vscode) is a decoy still starts', bad.ok === true, JSON.stringify(bad));
    let threw = null; const n0 = rail2.posted.length;
    try { await h2.run('chatRibbon.refresh'); h2.open('chatRibbon.waiting', { ready: false }); h2.set('chatRibbon.followClear', false); } catch (e) { threw = e; }
    ok('s8 commands and views of that core work through the host api (no throw, calls reach the fake)', !threw && rail2.posted.length > n0 && rail2.posted.slice(n0).some(m => m.type === 'data'), threw ? threw.message : rail2.posted.length + ' vs ' + n0);
    h2.dispose();
  });

  // ---- s7: the shipped files hold no reload string ----
  await sect(async () => {
    const ignored = fs.readFileSync(path.join(root, '.vscodeignore'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const skipDir = new Set(['node_modules', '.git', 'tests', 'scripts']);
    const hits = [];
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (!skipDir.has(e.name)) walk(p); continue; }
        if (/\.vsix$/.test(e.name) || e.name === '.gitignore' || /\.(png|svg|ico)$/.test(e.name)) continue;
        const t = fs.readFileSync(p, 'utf8');
        if (/reloadWindow|restartExtensionHost/.test(t)) hits.push(path.relative(root, p));
      }
    })(root);
    ok('s7 no reloadWindow / restartExtensionHost string in any shipped file', hits.length === 0 && ignored.length > 0, hits.join(', '));
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
