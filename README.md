# House Panel: Prompt Rail for Claude Code (unofficial)

An unofficial add-on for VS Code. It is **not made by, endorsed by or affiliated with Anthropic**. "Claude" and "Claude Code" belong to Anthropic. This extension only reads files that Claude Code already writes on your machine.

House Panel adds a side panel called **Prompt rail**. It shows the chat you are in as a short list:

- every prompt you sent,
- the first line of Claude's final reply to each one,
- the questions Claude asked you, pinned on top until you answer them.

Click an option on a pinned question and the chat scrolls to that question, where you answer it with Claude Code's own buttons. The panel never types into the chat box and never presses Enter.

## Screenshot

![Claude Code prompt history with the questions waiting on you pinned above the conversation](images/panel.png)

## Install

1. Install the **Claude Code** extension for VS Code. House Panel needs it. It uses the Claude Code chat tab and its `claude-vscode.focus` command.
2. Install House Panel from the Marketplace, or run **Extensions: Install from VSIX...** with a `.vsix` file.
3. Click the House Panel icon in the activity bar.

## Commands

| Command | What it does |
|---|---|
| Prompt rail: Refresh | Re-reads the current transcript. |
| Prompt rail: Pick session | Choose a session by hand. Choose "Newest session (follow)" to go back to following. |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `housePanel.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `housePanel.followClear` | `true` | Join a cleared window's earlier transcript (same title, under 30 minutes apart) into one rail. |

## What it reads, writes and sends

- **Reads:** the session transcript files (`.jsonl`) that Claude Code keeps under `~/.claude/projects`. It reads the full text of the transcripts it shows, including your prompts and Claude's replies. It looks at the folders that match your open workspace. If none match, it lists sessions from all project folders.
- **Writes:** your clipboard only. "Copy message" and "Copy reply" write to it. "Jump to in chat" puts a search text on the clipboard, opens the chat's find box, then puts your old clipboard text back.
- **Network:** none. The code has no network calls, and the panel page is locked down so it cannot load remote content.
- **Files:** it does not write, rename or delete any file.
- **Log:** an output channel called "House Panel" records tab labels and the first 60 characters of text it searched for. It stays on your machine.

## Limits

- It depends on how Claude Code stores transcripts and names its chat tabs. A Claude Code update can change that and break matching.
- Following the chat tab works by matching the tab title to a session title. An unnamed or duplicate title can pick the wrong session. Use "Pick session" then.
- "Jump to in chat" and the option click use the chat's find box. VS Code cannot tell this extension whether the chat found the text.
- Question and option detection reads the transcript. Questions written as plain prose are found by a simple rule (a line ending in a question mark).
- Tested on Windows in VS Code, and installed and opened in code-server on Linux with a sample transcript. macOS is not tested.
- Also run in desktop VS Code 1.147 on Windows (separate scratch profile) with the Claude Code extension: the rail followed the live chat tab and, with a synthetic transcript, showed prompts, replies and the pinned question. There is no paste-an-answer button: Claude Code's own question box holds focus while a question waits, so the panel does not try to answer for you. "Jump to in chat" and the option click (which scrolls to the question) were not confirmed in that automated run (the window was driven remotely and was not focused); test them by hand.

## Development

```
node tests/test-rail.js
node tests/test-segments.js
node tests/test-title.js
node tests/test-question-full.js
npx @vscode/vsce package
```

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`.
