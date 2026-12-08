// Feature 1 (pure part): which prompt does next / previous / first / last / go-to land on? No vscode, no file access.
'use strict';

// op: 'next' | 'prev' | 'first' | 'last' | 'goto'. cur: current index or null. count: number of prompts. arg: 1-based number for goto.
// Returns the new index, or null when there is nowhere to go (no prompts, or a goto number out of range).
// With nothing selected yet, next lands on the first prompt and previous on the last. At either end the selection stays put.
function target(op, cur, count, arg) {
  if (!count || count < 1) return null;
  const c = Number.isInteger(cur) && cur >= 0 && cur < count ? cur : null;
  switch (op) {
    case 'first': return 0;
    case 'last': return count - 1;
    case 'next': return c == null ? 0 : Math.min(c + 1, count - 1);
    case 'prev': return c == null ? count - 1 : Math.max(c - 1, 0);
    case 'goto': { const n = parseInt(arg, 10); return n >= 1 && n <= count && String(n) === String(arg).trim() ? n - 1 : null; }
    default: return null;
  }
}

module.exports = { target };
