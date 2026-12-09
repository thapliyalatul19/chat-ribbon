// Every read of a transcript or the decision file goes through here. A file is read only when it is a regular file (not a
// link, a pipe or a folder), its real path (links, "..", junctions resolved) lies inside the folder it must lie in, and only up
// to a byte cap: a longer file gives its last part, and the result says so. No network, no vscode.
'use strict';
const fs = require('fs');
const path = require('path');

const MiB = 1048576;
const LIMITS = {
  PARSE: 24 * MiB,        // one transcript parsed for the ribbon: its last 24 MiB
  TITLE_TAIL: 2 * MiB,    // title lookups: the last 2 MiB, then the first 256 KiB
  TITLE_HEAD: 256 * 1024,
  HEAD: 256 * 1024,       // first-prompt lookups
  DECISION: 8 * MiB,      // the decision file: its last 8 MiB
};

const fold = p => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p);

// True when `child` is `parent` or lies below it. Both are real (link-free) paths.
function isInside(parent, child) {
  const rel = path.relative(fold(parent), fold(child));
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function realOrNull(p) { try { return fs.realpathSync(p); } catch { return null; } }

// The checked real path of a file, or null. root = a folder it must lie in, or null for "no folder rule" (regular file only).
// Directory entries that are links are refused as well as files that are: a link is never an expected transcript.
function checkedFile(file, root) {
  let l;
  try { l = fs.lstatSync(file); } catch { return null; }
  if (l.isSymbolicLink() || !l.isFile()) return null;
  const real = realOrNull(file);
  if (!real) return null;
  if (root) { const rr = realOrNull(root); if (!rr || !isInside(rr, real)) return null; }
  return real;
}

// Open a checked file and verify what was opened is the regular file that was checked (a swap between the two steps fails).
// Returns { fd, size, real } or throws an Error with .code 'EOUTSIDE'.
function openChecked(file, root) {
  const real = checkedFile(file, root);
  if (!real) { const e = new Error('not a regular file inside the allowed folder'); e.code = 'EOUTSIDE'; throw e; }
  const before = fs.lstatSync(real);
  const fd = fs.openSync(real, 'r');
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || (before.ino && st.ino && (before.ino !== st.ino || before.dev !== st.dev))) { const e = new Error('the file changed while it was being opened'); e.code = 'EOUTSIDE'; throw e; }
    return { fd, size: st.size, real };
  } catch (e) { try { fs.closeSync(fd); } catch { /* closed */ } throw e; }
}

// The last `maxBytes` of the file as text (all of it when shorter). When the read starts mid-file the first, partial line is
// dropped. Returns { text, size, read, truncated, start } (start = byte offset of the first kept byte).
function readTail(file, { root = null, maxBytes = LIMITS.PARSE } = {}) {
  const { fd, size } = openChecked(file, root);
  try {
    const n = Math.min(size, maxBytes);
    const buf = Buffer.alloc(n);
    let got = 0;
    while (got < n) { const r = fs.readSync(fd, buf, got, n - got, size - n + got); if (!r) break; got += r; }
    let start = size - n, from = 0;
    if (n < size) {                                   // cut mid-file: skip to the first whole line
      const nl = buf.indexOf(10);
      from = nl < 0 ? got : nl + 1; start += from;
    }
    return { text: buf.toString('utf8', from, got), size, read: got, truncated: n < size, start };
  } finally { fs.closeSync(fd); }
}

// The first `maxBytes` of the file (the last, partial line dropped when the file is longer).
function readHead(file, { root = null, maxBytes = LIMITS.HEAD, keepPartial = false } = {}) {
  const { fd, size } = openChecked(file, root);
  try {
    const n = Math.min(size, maxBytes);
    const buf = Buffer.alloc(n);
    let got = 0;
    while (got < n) { const r = fs.readSync(fd, buf, got, n - got, got); if (!r) break; got += r; }
    let text = buf.toString('utf8', 0, got);
    if (n < size && !keepPartial) { const i = text.lastIndexOf('\n'); text = i < 0 ? '' : text.slice(0, i + 1); }
    return { text, size, read: got, truncated: n < size };
  } finally { fs.closeSync(fd); }
}

// Real directory check for a folder holding transcripts: it must lie inside the projects folder.
function dirInside(dir, root) {
  const rr = realOrNull(root), rd = realOrNull(dir);
  return !!rr && !!rd && isInside(rr, rd);
}

module.exports = { LIMITS, MiB, isInside, checkedFile, openChecked, readTail, readHead, dirInside, realOrNull };
