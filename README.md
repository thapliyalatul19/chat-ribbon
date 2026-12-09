# Chat Ribbon for Claude Code

**Never lose your place. Never miss a question.**

Chat Ribbon is a side panel for VS Code that lists every prompt of your Claude Code chat, with the first line of each reply and the questions Claude is waiting on pinned at the top.

![Chat Ribbon in the side bar: prompts, one-line replies and a Waiting on you bar](images/hero.png)

_Sample data._

## Install

1. Install the **Claude Code** extension for VS Code.
2. Install Chat Ribbon from the Marketplace, or run **Extensions: Install from VSIX...** with the `.vsix` file from the GitHub release.
3. Click the Chat Ribbon icon in the activity bar. It follows your Claude Code chat with no setup.

## What you get

### Timeline of your prompts

Every prompt with the time you sent it and the first line of Claude's reply. Click one, or step with the keyboard (`Alt+Shift+Down` and `Alt+Shift+Up`).

![The timeline: each prompt with its time and the first line of the reply](images/timeline.png)

![Stepping from prompt to prompt with the keyboard](images/keys-prompts.gif)

### Search a long chat

Type words to show only the prompts whose prompt or reply contains all of them. Words are highlighted, **Enter** goes to the next hit, **Escape** clears.

![Search with highlighted words and a 1 of 2 counter](images/search.png)

![Search in action](images/search.gif)

### Details on every prompt

Open a prompt to see how long the turn took, how it ended, the tools used and the files changed.

![A prompt with its details open](images/details.png)

### Questions pinned until you answer

A question from Claude Code's own menu is labelled **Answer requested**; a reply that ends in a question mark is labelled **Possible question**. Each stays at the top until you answer.

![A question from Claude, shown as its own card](images/question.png)

### Open decisions (optional)

Keep questions that need your answer in a file and Chat Ribbon shows them one at a time, with option buttons (a star marks the recommended one), a box for your own answer and a **Send answer** button. Answering appends one line to the file and never edits an existing line. Setup: set `chatRibbon.decisionFile` to a JSON Lines file. Format: [docs/decision-file-format.md](docs/decision-file-format.md); sample: [examples/decisions.example.jsonl](examples/decisions.example.jsonl).

![Open decisions, one card at a time](images/decisions.png)

### Chats waiting on you

One list of every Claude Code chat on this computer whose last turn ended in a question to you, with how long each has waited. Click a row of the open folder to open that chat.

![Chats waiting on you](images/waiting.png)

## Privacy

- Chat Ribbon works on your computer and makes **no network requests**.
- It reads the chat files Claude Code writes (`~/.claude/projects` by default) and the one decision file you name. Those chat files can hold confidential text.
- The only file it ever changes is the decision file, by adding one line per answer.
- The output log records lengths, file names and error types, never prompt or search text.

Unofficial, not affiliated with Anthropic. "Claude" and "Claude Code" name only the product this works with.

## Commands and keys

| Command | Default key |
|---|---|
| Chat Ribbon: Next prompt | `Alt+Shift+Down` |
| Chat Ribbon: Previous prompt | `Alt+Shift+Up` |
| Chat Ribbon: First prompt | `Alt+Shift+Home` |
| Chat Ribbon: Last prompt | `Alt+Shift+End` |
| Chat Ribbon: Go to prompt number... | `Alt+Shift+G` |
| Chat Ribbon: Refresh | none |
| Chat Ribbon: Pick session | none |

The keys work while a Claude Code chat or the Ribbon has focus. Change them in VS Code's Keyboard Shortcuts or turn them off with `chatRibbon.keyboardShortcuts`.

The header says which chat is shown: `Following` (chosen automatically from the tab you focused), `Selected` (you picked it with **Pick session**), or `Saved chat` (not written for 30 minutes). When a tab title fits several chats or none, the header says so; use **Pick session**.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `chatRibbon.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `chatRibbon.decisionFile` | empty | Decision file (JSON Lines). Empty hides Open decisions. |
| `chatRibbon.scrollChatByPaste` | `false` | Also scroll the chat itself to the selected prompt (chat in an editor tab only). |
| `chatRibbon.followClear` | `true` | Join the chat before a `/clear` into one list. |
| `chatRibbon.waitingAlert` | `false` | One notification when a chat starts waiting on you. |
| `chatRibbon.waitingMaxAgeDays` | `14` | Older chats are not listed in Chats waiting on you. |
| `chatRibbon.answerReadTimeoutMinutes` | `5` | Minutes to wait for a read line before "not read yet". |
| `chatRibbon.autoRevealDecisions` | `true` | Bring Open decisions into sight when a new question appears. |
| `chatRibbon.keyboardShortcuts` | `true` | The five Alt+Shift keys. |

The settings that choose which files are read or written are taken only from your user or machine settings; a folder's `.vscode/settings.json` cannot change them.

## Troubleshooting

- **The Ribbon is empty:** the message says why (Claude Code not installed, no chats found, projects folder unreadable, no chat for the open folder). Use **Pick session** for a chat of another folder.
- **It follows the wrong chat:** matching works by tab title. Use **Pick session**. A side-bar chat has no tab title, so the newest chat is followed.
- **Long chats:** the last 800 prompts and at most 8 MiB of text are shown; the header says "showing the last N".
- **After a Claude Code update** matching can break until Chat Ribbon is updated.

## Build from source

```
npm ci
npm test
npx @vscode/vsce package
```

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`. To report a problem privately, see `SECURITY.md`.
