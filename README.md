# Chat Ribbon for Claude Code

**Never lose your place. Never miss a question.**

Chat Ribbon adds a timeline of your Claude Code chat to the VS Code sidebar: your prompts and Claude's replies with the time of each prompt, search, and the questions Claude is waiting on pinned at the top.

![Chat Ribbon beside your editor: prompts and replies, with the questions waiting for you pinned at the top](images/hero.png)

_Sample data._

## Install

1. Install the **Claude Code** extension for VS Code.
2. Open Extensions, search for **Chat Ribbon for Claude Code** and click Install. (Or download the `.vsix` from the GitHub release and run **Extensions: Install from VSIX...**.)
3. Open a Claude Code chat, or start a new one.
4. Click the Chat Ribbon icon in the activity bar. Your prompts, replies and waiting questions appear with no setup.

If the wrong chat shows, run **Chat Ribbon: Pick session** from the Command Palette.

## Features

### Timeline of your prompts

Your prompts with the time you sent each one, and Claude's replies under them (a very long reply is folded). Click a prompt, or step with the keyboard (`Alt+Shift+Down` and `Alt+Shift+Up`). That selects the prompt in the Ribbon. To also scroll the Claude Code chat to it, turn on `chatRibbon.scrollChatByPaste`; it works when the chat is open in an editor tab and is off by default. The **Jump to in chat** button under a reply scrolls the same way and needs the same setting.

![The timeline: each prompt with its time and the reply under it](images/timeline.png)

![Stepping from prompt to prompt with the keyboard](images/keys-prompts.gif)

### Search a long chat

Type words to show only the prompts whose prompt or reply contains all of them. Words are highlighted and a counter shows where you are. **Enter** goes to the next hit, **Shift+Enter** to the previous one, **Escape** clears.

![Search with highlighted words and a 1 of 2 counter](images/search.png)

![Search in action](images/search.gif)

### Per-prompt details

Open **Details** under a reply to see how long the turn took, how it ended, the tools used and the files changed. **Copy message** and **Copy reply** copy the text.

![A prompt with its details open](images/details.png)

### Waiting on you

A question from Claude Code's own menu is labelled **Answer requested**; a line of a reply that ends in a question mark is labelled **Possible question**. They stay pinned at the top until you answer, which you do in the Claude Code chat. This needs no setup and no decision file; with a decision file set (below), the pinned bar lists that file's open decisions instead.

![A question from Claude, shown as its own card](images/question.png)

### Open decisions (optional)

Keep questions that need your answer in a file and Chat Ribbon shows them one at a time, with option buttons (a star marks the recommended one) and a box for your own answer.

Click **Send answer** to save it: this appends one line to the file and never edits an existing line. The view then shows "Answer saved", and "Read by ..." once a program or person that uses the file adds its own `read` line (see the format below).

Setup: set `chatRibbon.decisionFile` in your user settings to a JSON Lines file. Format: [docs/decision-file-format.md](docs/decision-file-format.md); sample: [examples/decisions.example.jsonl](examples/decisions.example.jsonl).

![Open decisions, one card at a time](images/decisions.png)

### Chats waiting on you

One list of the Claude Code chats whose last turn ended in a question to you, with how long each has waited. A chat that is running and has stopped on a tool call with no result for 15 seconds or more is listed as "May be waiting for permission" with the tool and what it wants to run; it leaves the list when the call is answered. It may also be a long-running tool, since the chat's file cannot tell the two apart. With `chatRibbon.permissionWaitFolder` set to a folder that a Claude Code hook writes to, such a chat is listed only when its file says so, at once, as "Waiting for permission" ([file format and example hook](docs/permission-wait-folder.md)). Chats older than 14 days are left out (`chatRibbon.waitingMaxAgeDays`). Click a row of the folder you have open to open that chat. A row from another folder copies the command that resumes it; paste it in a terminal opened in that folder.

![Chats waiting on you](images/waiting.png)

## Settings

| Setting | Default | What it does |
|---|---|---|
| `chatRibbon.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `chatRibbon.decisionFile` | empty | Decision file (JSON Lines). Empty hides Open decisions. |
| `chatRibbon.scrollChatByPaste` | `false` | Also scroll the chat itself to the selected prompt (chat in an editor tab only). |
| `chatRibbon.followClear` | `true` | Join the chat before a `/clear` into one list. |
| `chatRibbon.waitingAlert` | `false` | One notification when a chat starts waiting on you. |
| `chatRibbon.waitingMaxAgeDays` | `14` | Older chats are not listed in Chats waiting on you. |
| `chatRibbon.permissionWaitFolder` | empty (off) | Full path of a folder where a Claude Code hook records permission prompts ([format](docs/permission-wait-folder.md)). When set, a running tool call is listed only when such a file says it waits for permission. |
| `chatRibbon.answerReadTimeoutMinutes` | `5` | After you answer a decision, minutes to wait for a `read` line in the decision file (added by whoever consumes the answer) before the view says "not read yet". |
| `chatRibbon.autoRevealDecisions` | `true` | Bring Open decisions into sight when a new question appears. |
| `chatRibbon.revealScope` | `chat-windows` | Which window brings Open decisions into sight for a new question: `chat-windows` (a window that holds a Claude Code chat), `this-window` (the window you last clicked in) or `all`. |
| `chatRibbon.update.folder` | empty (off) | A folder that holds new builds named `chat-ribbon-x.y.z.vsix`. When a newer one is there, an Update button appears; one click installs it into this VS Code profile and starts it in this window at once, with no window reload. A window still running 0.3.4 or older uses that version's button, which reloads the window: after the first move to 0.3.5 or later, run **Developer: Restart Extensions** once in each window before you click Update. |
| `chatRibbon.update.allowPrerelease` | `false` | Also offer builds whose version has a tag, such as `0.4.0-beta.1`. |
| `chatRibbon.hideEmptySections` | `true` | Hide Open decisions and Chats waiting on you while they are empty. |
| `chatRibbon.keyboardShortcuts` | `true` | Turns the default Alt+Shift keyboard shortcuts on or off. |

The settings that choose which files are read or written are taken only from your user or machine settings; a folder's `.vscode/settings.json` cannot change them.

## Commands and keyboard shortcuts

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

## Troubleshooting

- **The Ribbon is empty:** the message says why (Claude Code not installed, no chats found, projects folder unreadable, no chat for the open folder). Use **Pick session** for a chat of another folder.
- **It follows the wrong chat:** matching works by tab title. Use **Pick session**. A chat in the sidebar has no tab title, so the newest chat is followed.
- **Long chats:** the last 800 prompts and at most 8 MiB of text are shown; the header says "showing the last N".
- **After a Claude Code update** matching can break until Chat Ribbon is updated.

## Privacy

- Chat Ribbon works on your computer and makes **no network requests**.
- It reads the chat files Claude Code writes (`~/.claude/projects` by default) and the one decision file you name. Those chat files can hold confidential text.
- The only file it ever changes is the decision file, by adding one line per answer.
- The output log records lengths, file names and error types, never prompt or search text.

Unofficial, not affiliated with Anthropic.

## Build from source

```
npm ci
npm test
npx @vscode/vsce package
```

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`. To report a problem privately, see `SECURITY.md`.
