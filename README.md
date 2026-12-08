# House Panel: Prompt Rail for Claude Code (unofficial)

An unofficial add-on for VS Code. It is **not made by, endorsed by or affiliated with Anthropic**. "Claude" and "Claude Code" belong to Anthropic. This extension only reads files that Claude Code already writes on your machine.

House Panel adds a side panel called **Prompt rail**. It shows the chat you are in as a short list:

- every prompt you sent,
- the first line of Claude's final reply to each one,
- the questions Claude asked you, pinned on top until you answer them.

New in 0.2.0: one scroll for the whole rail (no scroll boxes inside replies), long replies shown whole and folded only past about three screens, no redraw when nothing changed, your reading place kept when new turns arrive, and an optional **Open decisions** view with a **Waiting on you** bar (see below).

Click an option on a pinned question and the chat scrolls to that question, where you answer it with Claude Code's own buttons. The panel never types into the chat box and never presses Enter.

## Screenshots

All screenshots use invented content. `panel.png` is from 0.1.0 (code-server in a browser, so the layout is the older one). `rail-waiting.png` and `decisions.png` are 0.2.0, drawn in headless Chrome from the extension's own pages, not from a running VS Code window (see "Tested" below).

![Claude Code prompt history with the questions waiting on you pinned above the conversation](images/panel.png)

![The rail with a Waiting on you bar fed by a decision file](images/rail-waiting.png)

![The Open decisions view: one question as a whole card](images/decisions.png)

## Install

1. Install the **Claude Code** extension for VS Code. House Panel needs it. It uses the Claude Code chat tab and its `claude-vscode.focus` command.
2. Install House Panel from the Marketplace, or run **Extensions: Install from VSIX...** with a `.vsix` file.
3. Click the House Panel icon in the activity bar.

## Open decisions (optional)

If you keep questions that need your answer in a file, House Panel can show them. Set `housePanel.decisionFile` to the path of a JSON Lines file. The format is in [docs/decision-file-format.md](docs/decision-file-format.md) and a small sample is in [examples/decisions.example.jsonl](examples/decisions.example.jsonl).

- **Open decisions** view: one question at a time as a whole card, with option buttons (a star marks the recommended one) and a box for your own answer. Answered and acted-on questions go to a collapsed list.
- **Waiting on you** bar at the top of the Prompt rail: every open question in the file, with its age.
- Answering **appends one line** to the same file (`state: answered`). The panel first re-reads the file, so a question that was already answered is not answered twice. It never edits or deletes an existing line.
- With the setting empty (the default) the view is hidden and the bar is not drawn. With a file set, the bar shows the file's open questions instead of the transcript's open questions; questions that Claude asked in the chat are still on the cards in the rail.
- The panel does not run any program to deliver an answer. Whoever wrote the question reads the file.

Not included: any other views or buttons that need other files or programs; this extension reads only transcripts and, if you set it, the one decision file.

## Commands

| Command | What it does |
|---|---|
| Prompt rail: Refresh | Re-reads the current transcript. |
| Prompt rail: Pick session | Choose a session by hand. Choose "Newest session (follow)" to go back to following. |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `housePanel.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `housePanel.decisionFile` | empty | Decision file (JSON Lines). Empty hides the Open decisions view and the Waiting on you bar. |
| `housePanel.followClear` | `true` | Join a cleared window's earlier transcript (same title, under 30 minutes apart) into one rail. |

## What it reads, writes and sends

- **Reads:** the decision file named in `housePanel.decisionFile`, if you set one; and the session transcript files (`.jsonl`) that Claude Code keeps under `~/.claude/projects`. It reads the full text of the transcripts it shows, including your prompts and Claude's replies. It looks at the folders that match your open workspace. If none match, it lists sessions from all project folders.
- **Writes:** your clipboard. If you set `housePanel.decisionFile`, it also appends one line to that file each time you answer a question. "Copy message" and "Copy reply" write to it. "Jump to in chat" puts a search text on the clipboard, opens the chat's find box, then puts your old clipboard text back.
- **Network:** none. The code has no network calls, and the panel page is locked down so it cannot load remote content.
- **Files:** it reads the transcripts and the decision file (if set). The only write is the appended answer line; it never renames or deletes a file.
- **Log:** an output channel called "House Panel" records tab labels and the first 60 characters of text it searched for. It stays on your machine.

## Limits

- It depends on how Claude Code stores transcripts and names its chat tabs. A Claude Code update can change that and break matching.
- Following the chat tab works by matching the tab title to a session title. An unnamed or duplicate title can pick the wrong session. Use "Pick session" then.
- "Jump to in chat" and the option click use the chat's find box. VS Code cannot tell this extension whether the chat found the text.
- Question and option detection reads the transcript. Questions written as plain prose are found by a simple rule (a line ending in a question mark).
- Tested for 0.2.0: `npm test` (parser, decision file, rail layout and scroll at 390 and 1280 px, Open decisions view, credit check). The layout, scroll and decisions tests run the extension's own pages in headless Chrome with invented data; they print SKIPPED, and count as not run, when no Chrome or Edge is found.
- 0.2.0 package: built with `vsce package` and installed into a separate, empty VS Code profile without error. It was **not** opened in a running desktop VS Code window, and no live Claude Code chat fed it; the screenshots come from the headless-Chrome page, not from VS Code.
- The statements below were observed with 0.1.0 and not re-run for 0.2.0. Tested on Windows in VS Code, and installed and opened in code-server on Linux with a sample transcript. macOS is not tested.
- Also run in desktop VS Code 1.147 on Windows (separate scratch profile) with the Claude Code extension: the rail followed the live chat tab and, with a synthetic transcript, showed prompts, replies and the pinned question. There is no paste-an-answer button: Claude Code's own question box holds focus while a question waits, so the panel does not try to answer for you. "Jump to in chat" and the option click (which scrolls to the question) were not confirmed in that automated run (the window was driven remotely and was not focused); test them by hand.

## Development

```
node tests/test-rail.js
node tests/test-segments.js
node tests/test-title.js
node tests/test-question-full.js
node tests/test-decisionfile.js
node tests/test-rail-scroll.js    # browser; needs Chrome or Edge, else prints SKIPPED
node tests/test-decisions-view.js # browser
npx @vscode/vsce package
```

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`.
