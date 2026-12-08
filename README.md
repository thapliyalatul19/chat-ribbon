# Chat Ribbon for Claude Code

**Never lose your place. Never miss a question.** Prompts · Responses · Decisions

Your prompts, responses and open decisions - one click away. Local-first · Private by design.

Part of a pair for **Human-Centric Agent Observability**: making AI agents easier to understand, navigate and work with. Chat Ribbon covers interaction navigability and attention awareness. Its sibling, Status Strip for Claude Code, covers resource awareness.

An independent tool. Not made by, endorsed by or affiliated with Anthropic. "Claude" and "Claude Code" name only the product this works with and belong to Anthropic. This extension uses no Anthropic logo or icon. It only reads files that Claude Code already writes on your machine.

Chat Ribbon adds a side panel beside your Claude Code chat, with a view called **Ribbon**. It shows the chat you are in as a short list:

- every prompt you sent,
- the first line of Claude's final reply to each one,
- the questions Claude asked you, pinned on top until you answer them.

New in 0.3.0 (the first release under the name Chat Ribbon, see CHANGELOG): keyboard commands for next and previous prompt, a search box with highlight, the time on every prompt, a collapsed **Details** block on each prompt, a list of every chat waiting on you, and an "answer delivered" line for the optional decision file (all described below).

In 0.2.0: one scroll for the whole rail (no scroll boxes inside replies), long replies shown whole and folded only past about three screens, no redraw when nothing changed, your reading place kept when new turns arrive, and an optional **Open decisions** view with a **Waiting on you** bar (see below).

Click an option on a pinned question and the chat scrolls to that question, where you answer it with Claude Code's own buttons. The panel never types into the chat box and never presses Enter.

## Screenshots

All screenshots use invented content. They are drawn in headless Chrome from the extension's own pages, **not** from a running VS Code window (see "Limits" below).

![The ribbon: prompts, one-line replies and a Waiting on you bar with one open question](images/ribbon.png)

![The ribbon with a search, the time on each prompt, one selected prompt and its details open](images/rail-search-details.png)

![The Chats waiting on you view](images/chats-waiting.png)

![The Open decisions view: one question as a whole card](images/decisions.png)

![The Open decisions view with Answer saved, Read by and not read yet lines](images/decisions-delivery.png)

## Install

1. Install the **Claude Code** extension for VS Code. Chat Ribbon needs it. It uses the Claude Code chat tab and its `claude-vscode.focus` command.
2. Install Chat Ribbon from the Marketplace, or run **Extensions: Install from VSIX...** with a `.vsix` file.
3. Click the Chat Ribbon icon in the activity bar.

## Move between prompts by keyboard

Five commands move the selection in the rail and scroll the chat to that prompt (the same way "Jump to in chat" does):

| Command | Default key (Windows and Linux; the same keys on Mac) |
|---|---|
| Chat Ribbon: Next prompt | `Alt+Shift+Down` |
| Chat Ribbon: Previous prompt | `Alt+Shift+Up` |
| Chat Ribbon: First prompt | `Alt+Shift+Home` |
| Chat Ribbon: Last prompt | `Alt+Shift+End` |
| Chat Ribbon: Go to prompt number... | `Alt+Shift+G` |

The keys work when a Claude Code chat (in an editor tab or in a side bar) or the Ribbon has focus, and are left alone in a text editor, the terminal, the Search box, the Explorer and other input boxes. A text box inside another extension's own page reports the same conditions as the chat's side-bar box, so while a side bar or panel is showing a container that holds another extension's page, the keys are switched off for a side-bar chat (they still work inside the Ribbon, and with a chat in an editor tab in front). Not covered: another extension's page that you have dragged into a different container yourself. Inside the Ribbon the view reads these default keys itself (VS Code does not report a view with the cursor inside it as focused), so a rebinding made in Keyboard Shortcuts does not change them there. **The chat itself is scrolled only when it is in an editor tab:** Claude Code's side-bar chat has no find box, so there the Ribbon moves, nothing is typed anywhere, and the status bar tells you to open the chat in an editor tab. Claude Code's own previous/next prompt keys do step a side-bar chat, but one prompt at a time from wherever it is, and an extension cannot see which chat is there or where it stands, so the Ribbon does not use them. With nothing selected, Next goes to the first prompt and Previous to the last; at either end the selection stays. Why these keys: they are none of the keys in Claude Code's own `package.json` (`Alt+K`, `Alt+Y`, `Shift+Alt+Y`, `Ctrl+Alt+K`, `Ctrl+N`, `Ctrl+Alt+F`, `Ctrl+Shift+T`), and the VS Code editor commands that use `Alt+Shift+Up/Down` (copy line, expand selection) act only while an editor has focus, which a chat or the rail does not have. The Claude Code keys were read from its installed `package.json` (2.1.337); the VS Code defaults are from its documented list, not checked against a live Keyboard Shortcuts window. Quick presses are queued so only the last one scrolls the chat. On a chat joined across `/clear`, the rail can select a prompt from before the clear, but the chat in front of you no longer shows it, so the chat is not scrolled and a status-bar message says so. You can change any key in VS Code's Keyboard Shortcuts.

## Search, time and details

- **Search box** at the top of the rail: shows the prompts whose prompt or reply contains every word you typed, highlights the words, shows "n of N", **Enter** goes to the next hit, **Shift+Enter** to the previous one, **Escape** clears the box.
- **Time on every prompt:** today shows the time, an older day shows date and time, and the tooltip shows the full local date and time. It comes from the transcript.
- **Details** on each prompt (collapsed at first; one click or the **Right** arrow opens it, **Left** closes it; with a prompt selected the arrow keys act on it): how long the turn took (first to last time stamp), how it ended (answered, asked you a question, interrupted, error, still running), the tools used with counts, and the files edited or written. Paths inside your workspace folder are shown relative to it; a file outside it shows only its name. Edits made inside sub-agents are recorded elsewhere in the transcript and are not counted. "Still running" is only shown for the newest prompt of a transcript written in the last 5 minutes; a turn that stopped on a tool call and is older than that is shown as interrupted.

## Chats waiting on you

A second view lists every Claude Code chat on this machine whose last turn ended in a question to you (a menu question, or a last line of the reply that ends in a question mark) and that has no later message from you. Each row shows the project folder, the first line of the question and how long it has waited, longest first. Clicking a row of a chat that belongs to the folder this window has open asks Claude Code to open it (through Claude Code's own `vscode://anthropic.claude-code/open?session=...` address; VS Code asks you once to allow that). For a chat of another folder (Claude Code would start an empty chat), or without the Claude Code extension, it copies the command to resume the chat in a terminal and says so.

- Source: only Claude Code's own transcript files under the projects folder (all project folders, not only the open workspace). Only the end of each file is read, a file that did not change is not read again, and a scan runs at most every 10 seconds. A chat whose transcript is older than `chatRibbon.waitingMaxAgeDays` (14) is not listed. A chat you left with `/clear` is not listed when the new transcript starts with `/clear` within 30 minutes. Sub-agent transcripts are not chats.
- Optional alert: `chatRibbon.waitingAlert` (off by default) shows one VS Code notification when a chat starts waiting. Chats that were already waiting when VS Code started do not notify. It never plays a sound.

## Open decisions (optional)

If you keep questions that need your answer in a file, Chat Ribbon can show them. Set `chatRibbon.decisionFile` to the path of a JSON Lines file. The format is in [docs/decision-file-format.md](docs/decision-file-format.md) and a small sample is in [examples/decisions.example.jsonl](examples/decisions.example.jsonl).

- **Open decisions** view: one question at a time as a whole card, with option buttons (a star marks the recommended one) and a box for your own answer. Answered and acted-on questions go to a collapsed list.
- **Waiting on you** bar at the top of the Chat Ribbon: every open question in the file, with its age.
- Answering **appends one line** to the same file (`state: answered`). The panel first re-reads the file, so a question that was already answered is not answered twice. It never edits or deletes an existing line.
- With the setting empty (the default) the view is hidden and the bar is not drawn. With a file set, the bar shows the file's open questions instead of the transcript's open questions; questions that Claude asked in the chat are still on the cards in the rail.
- The panel does not run any program to deliver an answer. Whoever wrote the question reads the file.
- **Answer delivered:** after you answer, the view shows "Answer saved HH:MM". Whoever consumes the answer writes a second line `{"id":..., "state":"read", "by":..., "at":...}` and the view then shows "Read by <by> HH:MM". If no such line appears within `chatRibbon.answerReadTimeoutMinutes` (5) the view shows "not read yet" in the warning colour and counts such answers. The panel never writes the read line itself; the file is the only channel (format: [docs/decision-file-format.md](docs/decision-file-format.md)).
- The **Open decisions** section inside the view opens by itself when a new open question appears and collapses by itself when the last open question is answered. A VS Code extension cannot collapse a view pane, so the collapse is the section inside the view; the pane header stays. With `chatRibbon.autoRevealDecisions` (on by default) a new open question also brings the view into sight without taking keyboard focus.

Not included: any other views or buttons that need other files or programs; this extension reads only transcripts and, if you set it, the one decision file.

## Commands

| Command | What it does |
|---|---|
| Chat Ribbon: Refresh | Re-reads the current transcript. |
| Chat Ribbon: Pick session | Choose a session by hand. Choose "Newest session (follow)" to go back to following. |
| Chat Ribbon: Next / Previous / First / Last prompt, Go to prompt number | See "Move between prompts by keyboard". |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `chatRibbon.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `chatRibbon.decisionFile` | empty | Decision file (JSON Lines). Empty hides the Open decisions view and the Waiting on you bar. |
| `chatRibbon.followClear` | `true` | Join a cleared window's earlier transcript (same title, under 30 minutes apart) into one rail. |
| `chatRibbon.waitingAlert` | `false` | One notification when a chat starts waiting on you. Never a sound. |
| `chatRibbon.waitingMaxAgeDays` | `14` | Chats not written for longer than this are not listed in Chats waiting on you. |
| `chatRibbon.answerReadTimeoutMinutes` | `5` | Minutes to wait for a read line before the view says "not read yet". |
| `chatRibbon.autoRevealDecisions` | `true` | Bring the Open decisions view into sight when a new open question appears. |

Settings from the earlier name: the old `housePanel.*` keys (for example `housePanel.decisionFile`) are still read. If a setting is set under both names, the `chatRibbon.*` one wins. VS Code marks the old keys as renamed.

## What it reads, writes and sends

- **Reads:** (new in 0.3.0) the end of every transcript under the projects folder, to find chats waiting on you; the decision file named in `chatRibbon.decisionFile`, if you set one; and the session transcript files (`.jsonl`) that Claude Code keeps under `~/.claude/projects`. It reads the full text of the transcripts it shows, including your prompts and Claude's replies. The rail looks at the folders that match your open workspace (if none match, it lists sessions from all project folders); the Chats waiting on you view looks at all of them.
- **Writes:** your clipboard. If you set `chatRibbon.decisionFile`, it also appends one line to that file each time you answer a question. "Copy message" and "Copy reply" write to it. "Jump to in chat" (chat in an editor tab only) puts a search text on the clipboard, opens the chat's find box, then puts your old clipboard text back.
- **Network:** none. The code has no network calls, and the panel page is locked down so it cannot load remote content.
- **Files:** it reads the transcripts and the decision file (if set). The only write is the appended answer line; it never renames or deletes a file.
- **Log:** an output channel called "Chat Ribbon" records tab labels and the first 60 characters of text it searched for. It stays on your machine.

## Limits

- It depends on how Claude Code stores transcripts and names its chat tabs. A Claude Code update can change that and break matching.
- Following the chat tab works by matching the tab title to a session title. An unnamed or duplicate title can pick the wrong session. Use "Pick session" then.
- "Jump to in chat" and the option click use the chat's find box. VS Code cannot tell this extension whether the chat found the text.
- Question and option detection reads the transcript. Questions written as plain prose are found by a simple rule (a line ending in a question mark).
- Tested for 0.3.0: `npm test` (479 checks: tests that start the extension and fire every command and view, the key conditions against conditions measured in a real window, the selected prompt against the pinned bar, parser, decision file, rail layout and scroll, Open decisions view, the five 0.3.0 features and the old-setting-name check each with a red arm, a no-network check of the source and the page policies, credit check). The page tests run the extension's own pages in headless Chrome at 390 and 1280 px with invented data; they print SKIPPED, and count as not run, when no Chrome or Edge is found. The scan of 200 invented transcripts took about 0.1 s the first time and about 0.01 s when nothing had changed (in the test run on the build machine).
- 0.3.0 package: built with `vsce package` and walked in a real desktop VS Code window (the official Windows archive build, scratch profile, extensions and home folders) with invented transcripts and an invented decision file, driven over the debugging port. Without Claude Code (22 checks): the ribbon, the five keyboard commands pressed inside it, the selected prompt below the pinned bar, search, Details, the decision answers and read line, the waiting list. With Claude Code 2.1.339 installed and **signed out** (21 checks): the five keys with the chat in the side bar and in an editor tab; the keys left alone in a text editor, the terminal, the Search box and the Explorer; "Jump to in chat" and the keys scrolling the chat in an editor tab; nothing typed into a side-bar chat; opening a waiting chat of the open folder. All 43 checks passed. Keys were sent through the debugging port, not a physical keyboard, and a signed-in Claude Code (a live, growing chat) was not tested. The README screenshots come from the headless-Chrome pages, not from VS Code.
- The statements below were observed with 0.1.0 and not re-run for 0.2.0. Tested on Windows in VS Code, and installed and opened in code-server on Linux with a sample transcript. macOS is not tested.
- Also run in desktop VS Code 1.147 on Windows (separate scratch profile) with the Claude Code extension: the rail followed the live chat tab and, with a synthetic transcript, showed prompts, replies and the pinned question. There is no paste-an-answer button: Claude Code's own question box holds focus while a question waits, so the panel does not try to answer for you. "Jump to in chat" and the option click (which scrolls to the question) were not confirmed in that automated run (the window was driven remotely and was not focused); for 0.3.0 the jump is covered above.

## Development

```
node tests/test-rail.js
node tests/test-segments.js
node tests/test-title.js
node tests/test-question-full.js
node tests/test-decisionfile.js
node tests/test-rail-scroll.js    # browser; needs Chrome or Edge, else prints SKIPPED
node tests/test-decisions-view.js # browser
node tests/test-nav.js
node tests/test-details.js
node tests/test-panel-ui.js       # browser
node tests/test-waiting.js
node tests/test-waiting-view.js   # browser
node tests/test-delivery.js       # browser part
node tests/test-wiring-host.js    # starts the extension and fires every command and view
node tests/test-wiring-page.js    # browser; the same messages in the real pages
node tests/test-config.js
node tests/test-no-network.js
node scripts/make-screenshots.js  # redraws the 0.3.0 images
npx @vscode/vsce package
```

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`.
