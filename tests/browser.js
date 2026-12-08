// Runs a page in headless Chrome or Edge and returns its DOM after the page's scripts ran. No dependencies.
// The page writes its measurements into <pre id="out"> as JSON; callers read that. When no browser is found
// the browser tests print SKIPPED and exit 0, and say so, so a skipped run is never read as a pass.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

function findBrowser() {
  const c = [process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return c.find(p => p && fs.existsSync(p)) || null;
}

// Load `html` at width x height and return the JSON the page left in #out (or throw with the dumped page).
function runPage(html, width, height) {
  const exe = findBrowser();
  // Chrome will not make a window narrower than about 500 px. A narrower page is run inside an iframe of the wanted
  // width, so the page's own innerWidth is the width asked for. The wrapper copies the page's #out to its own.
  if (width < 520) {
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    html = `<!DOCTYPE html><html><body style="margin:0"><iframe id="f" style="width:${width}px;height:${height}px;border:0" srcdoc="${esc(html)}"></iframe><pre id="out"></pre>` +
      `<script>const t=setInterval(()=>{const o=document.getElementById('f').contentDocument&&document.getElementById('f').contentDocument.getElementById('out');if(o&&o.textContent){document.getElementById('out').textContent=o.textContent;clearInterval(t)}},50)</script></body></html>`;
    width = 600; height = height + 100;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-page-'));
  const file = path.join(dir, 'page.html');
  fs.writeFileSync(file, html);
  const r = spawnSync(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars=false', `--user-data-dir=${path.join(dir, 'profile')}`,
    `--window-size=${width},${height}`, '--virtual-time-budget=6000', '--dump-dom', 'file:///' + file.replace(/\\/g, '/')], { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
  const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(r.stdout || '');
  if (!m) throw new Error('page left no result: ' + String(r.stderr || '').slice(0, 300) + String(r.stdout || '').slice(0, 300));
  const txt = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return JSON.parse(txt);
}

module.exports = { findBrowser, runPage };
