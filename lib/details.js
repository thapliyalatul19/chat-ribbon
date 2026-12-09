// Feature 4 (host part): what happened inside each prompt's turn, read from the transcript records:
// how long it took, how it ended, which tools ran (counts), which files were edited or written.
// parseLines calls createCollector().onRecord(rec, currentPrompt) for every record and finish(prompts) at the end.
// Then the host calls present(prompts, ...) to get the shape the webview draws (paths made relative, end state decided).
// Edits made inside sub-agents are in other records (sidechains) and are not counted.
'use strict';

const FILE_TOOLS = { Edit: 'edited', MultiEdit: 'edited', NotebookEdit: 'edited', Write: 'wrote' };
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '');

function createCollector() {
  const pending = new Map();   // tool_use id -> { d, path, tool }
  const ensure = p => (p.det || (p.det = { first: null, last: null, tools: Object.create(null), files: [], lastKind: null }));
  return {
    onRecord(rec, p) {
      if (!p || !rec || rec.isSidechain) return;
      if (rec.type !== 'user' && rec.type !== 'assistant' && rec.type !== 'system') return;
      const d = ensure(p);
      const ts = Date.parse(rec.timestamp || '');
      if (!Number.isNaN(ts)) { if (d.first == null) d.first = ts; d.last = ts; }
      const content = rec.message && rec.message.content;
      if (rec.type === 'assistant') {
        if (rec.isApiErrorMessage) { d.lastKind = 'error'; return; }
        const blocks = Array.isArray(content) ? content : [];
        let sawTool = false;
        for (const b of blocks) {
          if (!b || b.type !== 'tool_use') continue;
          sawTool = true;
          const tn = String(b.name); d.tools[tn] = (d.tools[tn] || 0) + 1;
          const inp = b.input || {};
          const path = inp.file_path || inp.notebook_path;
          if (FILE_TOOLS[b.name] && typeof path === 'string' && path) pending.set(b.id, { d, path, tool: b.name });
        }
        if (sawTool) d.lastKind = 'tool';
        else if (blocks.some(b => b && b.type === 'text' && String(b.text || '').trim())) d.lastKind = 'ended';
        return;
      }
      if (rec.type === 'user') {
        if (Array.isArray(content) && content.some(b => b && b.type === 'tool_result')) {
          for (const b of content) {
            if (!b || b.type !== 'tool_result') continue;
            const pt = pending.get(b.tool_use_id);
            if (!pt) continue;
            pending.delete(b.tool_use_id);
            if (b.is_error) continue;
            const t = rec.toolUseResult && rec.toolUseResult.type;
            const op = pt.tool === 'Write' ? (t === 'create' ? 'created' : 'rewrote') : 'edited';
            const have = pt.d.files.find(f => f.path === pt.path);
            if (have) { if (have.op === 'edited' && op !== 'edited') have.op = op; } else pt.d.files.push({ path: pt.path, op });
          }
          d.lastKind = 'tool_result';
          return;
        }
        if (/^\[Request interrupted/.test(textOf(content).trim())) d.lastKind = 'interrupted';
      }
    },
    finish(prompts) {
      for (const p of prompts) {
        const d = p.det; delete p.det;
        if (!d) continue;
        p.details = { first: d.first, last: d.last, lastKind: d.lastKind,
          tools: Object.entries(d.tools).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), files: d.files };
      }
    },
  };
}

const norm = s => String(s).replace(/\\/g, '/');
const isWin = s => /^[A-Za-z]:[\\/]/.test(s) || String(s).startsWith('\\\\');

// Path inside a workspace folder -> relative path with "/"; any other path -> its file name only.
function relativize(abs, folders) {
  const a = norm(abs), win = isWin(abs);
  for (const f of folders || []) {
    const ff = norm(f).replace(/\/+$/, '');
    const ci = win || isWin(f);
    const A = ci ? a.toLowerCase() : a, F = ci ? ff.toLowerCase() : ff;
    if (A.startsWith(F + '/')) return a.slice(ff.length + 1);
  }
  return a.split('/').filter(Boolean).pop() || a;
}

// How the turn ended: interrupted | error | question (ended on a question nobody answered) | answered | running.
function endState(p, { isLast, now, mtime }) {
  const d = p.details;
  if (!d) return 'answered';
  if (d.lastKind === 'interrupted') return 'interrupted';
  if (d.lastKind === 'error') return 'error';
  // Ended on a question: the final reply asks something (answered later or not), or a menu question is still unanswered.
  if (p.questions && p.questions.some(q => q.source === 'prose' || q.answer == null)) return 'question';
  if (d.lastKind === 'ended') return 'answered';
  // The turn stopped on a tool call or a tool result. Only the newest turn of a file still being written is running.
  const fresh = isLast && now != null && mtime != null && now - mtime < 5 * 60 * 1000;
  return fresh ? 'running' : 'interrupted';
}

// The shape the webview draws. Does not change the parsed prompts. mtimes: { transcript file -> mtime ms }.
function present(prompts, { folders, now, mtimes } = {}) {
  return prompts.map((p, i) => {
    if (!p.details) return p;
    const d = p.details;
    const end = endState(p, { isLast: i === prompts.length - 1, now, mtime: mtimes ? mtimes[p.file] : undefined });
    return { ...p, details: {
      durationMs: d.first != null && d.last != null ? Math.max(0, d.last - d.first) : null,
      end, tools: d.tools,
      files: d.files.map(f => ({ path: relativize(f.path, folders), op: f.op })),
    } };
  });
}

module.exports = { createCollector, relativize, endState, present };
