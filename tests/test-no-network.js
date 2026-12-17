// The panel makes no network request. Reads every shipped source file (extension.js, lib/*.js, media/*.js) and fails on:
// a require of a network or process module, fetch / XMLHttpRequest / WebSocket / EventSource / sendBeacon, an http(s) address,
// and any webview page whose Content-Security-Policy does not start from default-src 'none' (or that allows connect-src).
// RED arms: the same checker on copies with an injected https require, a fetch call, and a loosened policy must flag each.
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (n, c, i) => { (c ? pass++ : fail++); console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${i ? '  — ' + i : ''}`); };

const files = ['extension.js', ...fs.readdirSync(path.join(root, 'lib')).filter(f => f.endsWith('.js')).map(f => 'lib/' + f), ...fs.readdirSync(path.join(root, 'lib', 'shared')).filter(f => f.endsWith('.js')).map(f => 'lib/shared/' + f), ...fs.readdirSync(path.join(root, 'media')).filter(f => f.endsWith('.js')).map(f => 'media/' + f)];
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

function problems(name, src) {
  const out = [], code = stripComments(src);
  for (const m of code.matchAll(/require\(\s*['"](?:node:)?(http|https|http2|net|tls|dgram|dns|child_process|worker_threads|cluster)['"]\s*\)/g)) out.push(`${name}: requires ${m[1]}`);
  for (const m of code.matchAll(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*[(.]/g)) out.push(`${name}: uses ${m[1]}`);
  for (const m of code.matchAll(/new\s+(XMLHttpRequest|WebSocket|EventSource)\b/g)) out.push(`${name}: uses ${m[1]}`);
  for (const m of code.matchAll(/https?:\/\/[^\s'"`)]+/g)) out.push(`${name}: address ${m[0].slice(0, 40)}`);
  for (const m of code.matchAll(/Content-Security-Policy"\s+content="([^"]*)"/g)) {
    if (!/^default-src 'none';/.test(m[1])) out.push(`${name}: policy does not start with default-src 'none'`);
    if (/connect-src|https?:|\*/.test(m[1])) out.push(`${name}: policy allows a network source`);
  }
  return out;
}

const all = files.flatMap(f => problems(f, fs.readFileSync(path.join(root, f), 'utf8')));
ok(`no network code in ${files.length} shipped source files`, all.length === 0, all.slice(0, 5).join('; '));
const ext = fs.readFileSync(path.join(root, 'lib/core.js'), 'utf8') + fs.readFileSync(path.join(root, 'lib/waiting-host.js'), 'utf8');
ok('every webview page (rail, Open decisions, Chats waiting on you) has a Content-Security-Policy starting from default-src \'none\'', (ext.match(/Content-Security-Policy" content="default-src 'none'/g) || []).length === 3);
ok('the only address the panel opens is Claude Code\'s own address, in the running editor\'s scheme (vscode:// by default)', /`\$\{\(vscode\.env && vscode\.env\.uriScheme\) \|\| 'vscode'\}:\/\/\$\{CLAUDE_CODE_ID\}\/open\?session=/.test(fs.readFileSync(path.join(root, 'lib/waiting-host.js'), 'utf8')) && !/openExternal\(vscode\.Uri\.parse\(\s*['"`]https?/.test(ext));
ok('package.json asks for no extension dependencies', !require('../package.json').extensionDependencies);

// RED arms
const base = fs.readFileSync(path.join(root, 'lib/waiting.js'), 'utf8');
ok('RED arm: an injected https require is flagged', problems('x', base + "\nconst h = require('https');").length === 1);
ok('RED arm: an injected fetch call is flagged', problems('x', base + "\nfetch('x');").some(p => /fetch/.test(p)));
ok('RED arm: an injected web address is flagged', problems('x', base + "\nconst u = 'https://example.org/p';").some(p => /address/.test(p)));
const html = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' https://x.org; connect-src https:;">`;
ok('RED arm: a loosened Content-Security-Policy is flagged', problems('x', html).length >= 2);
ok('RED arm: a comment that merely mentions a network word is not a false alarm', problems('x', "// never calls fetch( or https://x\n/* require('http') */\nconst a = 1;").length === 0);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
