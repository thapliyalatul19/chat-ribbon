# Chat Ribbon for Claude Code

**Never lose your place. Never miss a question.** Prompts · Responses · Decisions

Your prompts, responses and open decisions - one click away. Local-first · No network requests.

Part of a pair for **Human-Centric Agent Observability**: making AI agents easier to understand, navigate and work with. Chat Ribbon covers interaction navigability and attention awareness. Its sibling, Status Strip for Claude Code, covers resource awareness.

An independent tool. Not made by, endorsed by or affiliated with Anthropic. "Claude" and "Claude Code" name only the product this works with and belong to Anthropic. This extension uses no Anthropic logo or icon. It reads the chat files that Claude Code writes on your machine. The only file it changes is the optional decisions file, by adding a line (see Privacy).

Chat Ribbon adds a side panel beside your Claude Code chat, with a view called **Ribbon**. It shows the chat you are in as a short list:

- every prompt you sent,
- the first line of Claude's final reply to each one,
- the questions Claude asked you, pinned on top in the **Waiting on you** bar until you answer them. No setting is needed for this.

New in 0.3.0 (the first release under the name Chat Ribbon, see CHANGELOG): keyboard commands for next and previous prompt, a search box with highlight, the time on every prompt, a collapsed **Details** block on each prompt, a list of every chat waiting on you, and an "answer delivered" line for the optional decision file (all described below).

In 0.2.0: one scroll for the whole rail (no scroll boxes inside replies), long replies shown whole and folded only past about three screens, no redraw when nothing changed, your reading place kept when new turns arrive, an optional **Open decisions** view, whose file can also feed the **Waiting on you** bar (see below).

**Scrolling the chat is off by default (0.3.0).** To scroll the chat the extension has to open the chat's find box and paste into it, and VS Code does not tell an extension which control has the keyboard focus, so that paste cannot be proven to land in the right place. By default the Ribbon therefore only selects the prompt and the status bar says scrolling is off. If you want it, set `chatRibbon.scrollChatByPaste` to true (user or machine setting; a folder's settings cannot turn it on). It then pastes only when the chat tab is positively the one it targeted: the tab has a title, no other Claude Code chat tab has the same title, and the same tab is still in front before every step and right before the paste; otherwise nothing is pasted and the status bar says why. The remaining risk is yours to accept: if you click into another box during the half second the jump takes, the pasted search text (the first line of the message, up to 80 characters) can land there.

Click an option on a pinned question and the chat scrolls to that question, where you answer it with Claude Code's own buttons. The panel sends no prompt and does not type into the chat's message box; to scroll the chat (only when `chatRibbon.scrollChatByPaste` is on) it uses the chat's own find box.

## Which chat is shown

The header says how the chat was chosen:

| Header | Meaning |
|---|---|
| `Following: <title>` | Chosen automatically: the Claude Code tab you focused, or else the newest chat of the open folder. |
| `Selected: <title>` | You picked it. |
| `Saved chat: <title>` | Not written for 30 minutes and not matched to a focused tab, or a picked chat that old. |
| `Several chats match - pick one` | The tab title fits more than one chat, or two chats are being written and no tab tells them apart. The line below names the one on screen. |
| `No chat matches - pick one` | The focused Claude Code tab has a title no listed chat has. The line below names the chat still on screen. |

When there is nothing to show, the ribbon says which case it is and what to do next: **Claude Code is not installed** (no extension and no chats), **No Claude Code chats found**, **Projects folder cannot be read**, or **No chat matches the open folder** (a chat of another folder is not followed by itself; pick it with **Chat Ribbon: Pick session**).

## Waiting on you

The bar at the top of the ribbon lists the unanswered questions of the chat on screen. A question from Claude Code's own menu is labelled **Answer requested**. A line of a reply that ends in a question mark is labelled **Possible question**, because it may not be blocking anything. If you set a decision file, the bar shows that file's open questions instead.

## Screenshots

All screenshots use invented content. They are drawn in headless Chrome from the extension's own pages, **not** from a running VS Code window (see "Limits" below).

![The ribbon: prompts, one-line replies and a Waiting on you bar with one question found in the chat (no decision file needed)](images/ribbon.png)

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

The keys work when a Claude Code chat (in an editor tab or in a side bar) or the Ribbon has focus, and are left alone in a text editor, the terminal, the Search box, the Explorer and other input boxes. A text box inside another extension's own page reports the same conditions as the chat's side-bar box, so while a side bar or panel is showing a container that holds another extension's page, the keys are switched off for a side-bar chat (they still work inside the Ribbon, and with a chat in an editor tab in front). Not covered: another extension's page that you have dragged into a different container yourself. Inside the Ribbon the view reads these default keys itself (VS Code does not report a view with the cursor inside it as focused), so a rebinding made in Keyboard Shortcuts does not change them there. **The chat itself is scrolled only when `chatRibbon.scrollChatByPaste` is on and the chat is in an editor tab:** Claude Code's side-bar chat has no find box, so there the Ribbon moves, nothing is typed anywhere, and the status bar tells you to open the chat in an editor tab. Claude Code's own previous/next prompt keys do step a side-bar chat, but one prompt at a time from wherever it is, and an extension cannot see which chat is there or where it stands, so the Ribbon does not use them. With nothing selected, Next goes to the first prompt and Previous to the last; at either end the selection stays. Why these keys: they are none of the keys in Claude Code's own `package.json` (`Alt+K`, `Alt+Y`, `Shift+Alt+Y`, `Ctrl+Alt+K`, `Ctrl+N`, `Ctrl+Alt+F`, `Ctrl+Shift+T`), and the VS Code editor commands that use `Alt+Shift+Up/Down` (copy line, expand selection) act only while an editor has focus, which a chat or the rail does not have. The Claude Code keys were read from its installed `package.json` (2.1.337); the VS Code defaults are from its documented list, not checked against a live Keyboard Shortcuts window. Quick presses are queued so only the last one scrolls the chat. On a chat joined across `/clear`, the rail can select a prompt from before the clear, but the chat in front of you no longer shows it, so the chat is not scrolled and a status-bar message says so. You can change any key in VS Code's Keyboard Shortcuts.

## Search, time and details

- **Search box** at the top of the rail: shows the prompts whose prompt or reply contains every word you typed, highlights the words, shows "n of N", **Enter** goes to the next hit, **Shift+Enter** to the previous one, **Escape** clears the box.
- **Time on every prompt:** today shows the time, an older day shows date and time, and the tooltip shows the full local date and time. It comes from the transcript.
- **Details** on each prompt (collapsed at first; one click or the **Right** arrow opens it, **Left** closes it; with a prompt selected the arrow keys act on it): how long the turn took (first to last time stamp), how it ended (answered, asked you a question, interrupted, error, still running), the tools used with counts, and the files edited or written. Paths inside your workspace folder are shown relative to it; a file outside it shows only its name. Edits made inside sub-agents are recorded elsewhere in the transcript and are not counted. "Still running" is only shown for the newest prompt of a transcript written in the last 5 minutes; a turn that stopped on a tool call and is older than that is shown as interrupted.

## Chats waiting on you

A second view lists every Claude Code chat on this machine whose last turn ended in a question to you (a menu question, or a last line of the reply that ends in a question mark) and that has no later message from you. Each row shows the project folder, **Answer requested** (a menu question) or **Possible question** (a reply ending in a question mark), the first line of the question and how long it has waited, longest first. Clicking a row of a chat that belongs to the folder this window has open asks Claude Code to open it (through Claude Code's own `vscode://anthropic.claude-code/open?session=...` address; VS Code asks you once to allow that). For a chat of another folder (Claude Code would start an empty chat), or without the Claude Code extension, it copies the command to resume the chat in a terminal and says so.

- Source: only Claude Code's own transcript files under the projects folder (all project folders, not only the open workspace). Only the end of each file is read, a file that did not change is not read again, and a scan runs at most every 10 seconds. A chat whose transcript is older than `chatRibbon.waitingMaxAgeDays` (14) is not listed. A chat you left with `/clear` is not listed when the new transcript starts with `/clear` within 30 minutes. Sub-agent transcripts are not chats.
- Limits of the scan: the last 4 MiB of each file and 96 MiB per scan are read. A chat whose last reply is larger than that cannot be judged: the view then says how many long chats were not fully checked. The list is the recent chats in which a question was detected, not a promise to find every waiting chat on the machine.
- Optional alert: `chatRibbon.waitingAlert` (off by default) shows one VS Code notification when a chat starts waiting. Chats that were already waiting when VS Code started do not notify. It never plays a sound.

## Open decisions (optional)

If you keep questions that need your answer in a file, Chat Ribbon can show them. Set `chatRibbon.decisionFile` to the path of a JSON Lines file. The format is in [docs/decision-file-format.md](docs/decision-file-format.md) and a small sample is in [examples/decisions.example.jsonl](examples/decisions.example.jsonl).

- **Open decisions** view: one question at a time as a whole card, with option buttons (a star marks the recommended one) and a box for your own answer. Answered and acted-on questions go to a collapsed list.
- **Waiting on you** bar at the top of the Chat Ribbon: with a file set, every open question in the file, with its age.
- Answering **appends one line** to the same file (`state: answered`). The panel first re-reads the file, so a question that was already answered is not answered twice. It never edits or deletes an existing line.
- With the setting empty (the default) the **Open decisions** view is hidden, and the **Waiting on you** bar shows the unanswered questions found in the chat on screen. With a file set, the bar shows the file's open questions instead of the chat's; questions that Claude asked in the chat are still on the cards in the rail.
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
| `chatRibbon.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. User or machine settings only. |
| `chatRibbon.decisionFile` | empty | Decision file (JSON Lines). Empty hides the Open decisions view; the Waiting on you bar then shows the questions found in the chat on screen. User or machine settings only. |
| `chatRibbon.followClear` | `true` | Join a cleared window's earlier transcript (same title, under 30 minutes apart) into one rail. |
| `chatRibbon.waitingAlert` | `false` | One notification when a chat starts waiting on you. Never a sound. |
| `chatRibbon.waitingMaxAgeDays` | `14` | Chats not written for longer than this are not listed in Chats waiting on you. |
| `chatRibbon.answerReadTimeoutMinutes` | `5` | Minutes to wait for a read line before the view says "not read yet". |
| `chatRibbon.autoRevealDecisions` | `true` | Bring the Open decisions view into sight when a new open question appears. |
| `chatRibbon.keyboardShortcuts` | `true` | The five Alt+Shift keys. Turn off to remove them; the commands stay in the Command Palette. |

Settings from the earlier name: the old `housePanel.*` keys (for example `housePanel.decisionFile`) are still read. If a setting is set under both names, the `chatRibbon.*` one wins. VS Code marks the old keys as renamed.

`chatRibbon.projectsDir`, `chatRibbon.decisionFile`, `chatRibbon.waitingAlert`, `chatRibbon.waitingMaxAgeDays` and `chatRibbon.autoRevealDecisions` (and their old names) are read only from your user or machine settings. A value in a folder's `.vscode/settings.json` is ignored, so a cloned repository cannot change which files are read or written.

## Privacy

**At a glance.** Chat Ribbon processes Claude Code chat data on your computer. It reads the transcripts of the chat it shows and the endings of recent transcripts across all project folders, to find questions that may be unanswered. It makes no network requests. Jump and copy commands use the clipboard. If you set a decision file, answering a decision appends a line to that file. Read the details below before using it with sensitive chats: transcripts can hold confidential text, source code, or passwords pasted by mistake.

- **Reads:** the transcript files (`.jsonl`) under the Claude Code projects folder, `~/.claude/projects` by default. For the chat on screen, the whole text, including your prompts and Claude's replies (and the earlier files of a chat joined across `/clear`). To build the chat list and match tab titles, titles and first prompts of the recent chats of the open folder's project, which can mean reading those files whole; with no folder open or no match, of all project folders. For **Chats waiting on you**, the end of every recent transcript in all project folders. Also the decision file, if you set one.
- **Which files:** only regular files whose real path (links, `..` and junctions resolved) lies inside the projects folder, and the one decision file you name. A link or junction that leads out of the projects folder is ignored. The page cannot name a file: it sends an opaque id of a chat the extension itself listed, or a row number.
- **How much is read:** the last 24 MiB of a transcript and at most the last 800 prompts of it are drawn (the header then says "showing the last N MB of M MB" and "showing the last 800 of N prompts"), the first 256 KiB and last 2 MiB for titles, the last 8 MiB of the decision file.
- **Search box:** VS Code keeps the text of the search box in the panel's saved state on your computer. It can hold words from your chats.
- **Opens nothing else:** a test records every file the code opens while the views and commands run, and fails if one lies outside the projects folder and the decision file.
- **Clipboard:** "Copy message" and "Copy reply" put text on it. With `chatRibbon.scrollChatByPaste` on (it is off by default), "Jump to in chat", the keyboard commands and an option click on a question put a search text on it, paste that into the chat's find box and then put your old clipboard text back. Opening a waiting chat of another folder copies `claude --resume <session id>` only (and only for a session id in the usual form); open a terminal in that chat's folder first, then paste. The jump checks again, after each step and right before the paste, that the chat tab it chose is still in front, and puts your clipboard back only if it still holds its search text.
- **Writes:** only if you set `chatRibbon.decisionFile`: one appended line per answer. It never edits, renames or deletes a file.
- **Chat:** it sends no prompt, submits no answer to Claude Code's questions and does not type into the message box. Jumping uses the chat's find box.
- **Network:** no network requests. The panel pages are locked down so they cannot load remote content. Opening a waiting chat hands Claude Code's own `vscode://` address to VS Code.
- **Log:** the "Chat Ribbon" output channel records lengths, session file names and error types. It does not record prompt text, search text or tab titles. A decision-file or folder-scan error message can name a path.

## Limits

- Work limits per action: following a chat back through `/clear` reads at most 32 MiB in all (parses and title lookups share it); telling two matching chats apart reads only file heads (16 MiB at most); one waiting-list scan reads at most 96 MiB (checked before every read, head reads included) and looks at the 400 newest chats, the rest are reported as "not fully checked"; at most 8 MiB of prompt and reply text, and 800 prompts, are sent to the page, and the header says "showing the last N" when it cuts.
- Files: only regular files inside the projects folder are read; a link (file or project folder) is refused, and the file is checked again after it is opened. The projects folder itself may be reached through a link. On macOS the folder compare is exact (case matters). Windows junctions were tested; Linux was tested only by the review, macOS and case-sensitive Windows folders not at all.
- Titles are read from the first 256 KiB and the last 2 MiB of a transcript. A `/rename` in the middle of a very long chat can be missed; the ribbon then does not follow that tab, and "Jump to in chat" refuses to paste because the tab title and the ribbon's chat differ (nothing is pasted anywhere).

- Two answers to the same decision from two VS Code windows at the same moment can both be written; the later line wins when the file is read. The decision id is the key to use if you consume the file. The check before writing is best effort, not a lock.

- It depends on how Claude Code stores transcripts and names its chat tabs. A Claude Code update can change that and break matching.
- Following the chat tab works by matching the tab title to a session title. The header says when a title fits several chats or none; use "Pick session" then. A side-bar chat has no tab title, so the newest chat is followed.
- "Jump to in chat" and the option click use the chat's find box. VS Code cannot tell this extension whether the chat found the text.
- Question and option detection reads the transcript. Questions written as plain prose are found by a simple rule (a line ending in a question mark).
- Tested for 0.3.0: `npm test` (639 checks: tests that start the extension and fire every command and view, the key conditions against conditions measured in a real window, the selected prompt against the pinned bar, parser, decision file, rail layout and scroll, Open decisions view, the five 0.3.0 features and the old-setting-name check each with a red arm, the empty states, the header line, question labels, the log, folder settings and which files are opened, a no-network check of the source and the page policies, credit check). The page tests run the extension's own pages in headless Chrome at 390 and 1280 px with invented data; they print SKIPPED, and count as not run, when no Chrome or Edge is found. The scan of 200 invented transcripts took about 0.1 s the first time and about 0.01 s when nothing had changed (in the test run on the build machine).
- 0.3.0 package: built with `vsce package` and walked in a real desktop VS Code window (the official Windows archive build, scratch profile, extensions and home folders) with invented transcripts and an invented decision file, driven over the debugging port. Without Claude Code (22 checks): the ribbon, the five keyboard commands pressed inside it, the selected prompt below the pinned bar, search, Details, the decision answers and read line, the waiting list. With Claude Code 2.1.339 installed and **signed out** (21 checks): the five keys with the chat in the side bar and in an editor tab; the keys left alone in a text editor, the terminal, the Search box and the Explorer; "Jump to in chat" and the keys scrolling the chat in an editor tab; nothing typed into a side-bar chat; opening a waiting chat of the open folder. All 43 checks passed. After the second safety round the final package was walked again in the same way: without Claude Code the linked project folder was listed once, not twice, and a chat of 150 prompts of 120 KB each was cut to the last 35 prompts with the header saying so; with Claude Code 2.1.339 signed out the jump was refused with the setting off and searched with it on and one uniquely titled chat tab. The second-chat-tab case was covered by a unit test only (Claude Code did not open a second tab for the robot). Keys were sent through the debugging port, not a physical keyboard, and a signed-in Claude Code (a live, growing chat) was not tested. The README screenshots come from the headless-Chrome pages, not from VS Code.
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
node tests/test-release-items.js  # browser part
node tests/test-no-network.js
node scripts/make-screenshots.js  # redraws the 0.3.0 images
npx @vscode/vsce package
```


### Maintainer notes

Before every push run `npm run prepush`. It checks that every commit on the current branch has the maintainer as author and committer and no co-author trailer (`scripts/check-authors.js`), then runs all tests. One test (`tests/test-no-internal-names.js`) fails if any tracked file carries a tool-credit line or an internal work-tracking name.

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`.
