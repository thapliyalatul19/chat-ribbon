// What the ribbon header says about HOW the shown chat was chosen, and which kind of "nothing to show" this is.
// Pure except readProjects (reads the projects folder listing). No vscode.
'use strict';
const fs = require('fs');
const rail = require('./rail');

const SAVED_AFTER_MS = 30 * 60000;   // a chat not written for this long, and not open in the focused tab, is a saved chat
const LIVE_MS = 120000;              // two chats written within this long are both live: following one of them is a guess

// The project folders of the projects root. error: it exists but cannot be listed. A missing folder is just empty.
function readProjects(root) {
  try { return { names: fs.readdirSync(root), error: null }; }
  catch (e) { return { names: [], error: e && e.code === 'ENOENT' ? null : String((e && e.code) || 'unknown error') }; }
}

// One chat cleared with /clear is several files: drop every hit that a newer hit already holds as an earlier part.
// Needs the projects folder (every read is checked against it); without it nothing is read and every hit counts on its own.
// Only file heads and titles are read (a shared 16 MiB budget), never a whole transcript.
function distinctChats(hits, root = null) {
  const held = new Set();
  const out = [];
  const budget = { left: 16 * 1048576 };
  for (const s of hits) {                     // newest first
    if (held.has(s.file)) continue;
    out.push(s);
    if (root && hits.length > 1) { try { for (const f of rail.chainFiles(s.file, { root, budget })) held.add(f); } catch { /* unreadable: counts on its own */ } }
  }
  return out;
}

const PICK = 'Use "Chat Ribbon: Pick session" to choose a chat.';
const TAB = 'Open Claude Code in an editor tab to jump to messages.';

// Which empty state, in the order the causes happen. null = there is a chat to show.
function emptyState({ file, root, error, sessions, installed, folderUnmatched }) {
  if (file) return null;
  if (error) return { kind: 'unreadable', head: 'Projects folder cannot be read', text: `${root} (${error})`,
    next: ['Check the chatRibbon.projectsDir setting and the folder\'s permissions, then run "Chat Ribbon: Refresh".'] };
  if (!sessions) {
    if (!installed) return { kind: 'not-installed', head: 'Claude Code is not installed', text: `No Claude Code extension in this window and no chats in ${root}.`,
      next: ['Install the Claude Code extension and send a prompt.', 'If you use Claude Code in a terminal only, send one prompt there, or set chatRibbon.projectsDir.'] };
    return { kind: 'no-transcripts', head: 'No Claude Code chats found', text: `Nothing in ${root} yet.`,
      next: ['Send a prompt in Claude Code; the chat appears here.', TAB] };
  }
  if (folderUnmatched) return { kind: 'no-folder-match', head: 'No chat matches the open folder', text: 'There are chats of other folders on this computer.', next: [PICK, TAB] };
  return { kind: 'none', head: 'No chat selected', text: '', next: [PICK, TAB] };
}

// The header line. m: { pinned, tab: null|'one'|'many'|'none', liveRivals, mtime, now, title }.
function headerState(m) {
  const t = m.title || 'Untitled session';
  const old = m.now - m.mtime > SAVED_AFTER_MS;
  if (m.pinned) return old ? { kind: 'saved', text: 'Saved chat: ' + t } : { kind: 'selected', text: 'Selected: ' + t };
  if (m.tab === 'many') return { kind: 'ambiguous', text: 'Several chats match - pick one' };
  if (m.tab === 'none') return { kind: 'nomatch', text: 'No chat matches - pick one' };
  if (m.tab === 'one') return { kind: 'following', text: 'Following: ' + t };
  if (m.liveRivals) return { kind: 'ambiguous', text: 'Several chats match - pick one' };
  return old ? { kind: 'saved', text: 'Saved chat: ' + t } : { kind: 'following', text: 'Following: ' + t };
}

module.exports = { readProjects, distinctChats, emptyState, headerState, SAVED_AFTER_MS, LIVE_MS };
