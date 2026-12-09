# Chat Ribbon for Claude Code

**Never lose your place. Never miss a question.** Prompts · Responses · Decisions

Chat Ribbon adds a side panel beside your Claude Code chat. Its **Ribbon** view lists every prompt you sent, the first line of Claude's final reply to each one, and the questions Claude asked you, pinned on top until you answer them. Click or use the keyboard to move through a long chat.

Unofficial: not made by, endorsed by or affiliated with Anthropic. "Claude" and "Claude Code" name only the product this works with. Part of a pair with Status Strip for Claude Code.

![The Ribbon: prompts, one-line replies and a Waiting on you bar](images/ribbon-main.png)

_Sample data._

## What you get

- **Ribbon:** all prompts of the chat you are in, each with its time and the first line of the reply. A long reply is shown whole and folds only past about three screens.
- **Waiting on you:** the questions Claude asked you, pinned at the top. A question from Claude Code's own menu is labelled **Answer requested**; a reply line that ends in a question mark is labelled **Possible question**.
- **Search:** type words to show only the prompts whose prompt or reply contains all of them. Words are highlighted, **Enter** goes to the next hit, **Escape** clears.
- **Details** on each prompt: how long the turn took, how it ended, the tools used and the files edited.
- **Chats waiting on you:** one list of every Claude Code chat on this computer whose last turn ended in a question to you.
- **Open decisions** (optional): questions kept in a file, shown one at a time with option buttons and a box for your own answer.
- **Keyboard:** next, previous, first and last prompt, and go to prompt number.

![Search with highlighted words](images/ribbon-search.png)

![A prompt with its Details open](images/ribbon-details.png)

![A question from Claude, shown as Answer requested](images/ribbon-question.png)

## Install

1. Install the **Claude Code** extension for VS Code. Chat Ribbon works beside it.
2. Install Chat Ribbon from the Marketplace, or run **Extensions: Install from VSIX...** with the `.vsix` file from the GitHub release.
3. Click the Chat Ribbon icon in the activity bar. The Ribbon follows your Claude Code chat with no setup.

## Which chat is shown

The header says how the chat was chosen:

| Header | Meaning |
|---|---|
| `Following: <title>` | Chosen automatically: the Claude Code tab you focused, or else the newest chat of the open folder. |
| `Selected: <title>` | You picked it with **Chat Ribbon: Pick session**. |
| `Saved chat: <title>` | Not written for 30 minutes and not matched to a focused tab. |
| `Several chats match - pick one` | The tab title fits more than one chat. Use **Pick session**. |
| `No chat matches - pick one` | The focused tab has a title no listed chat has. Use **Pick session**. |

When there is nothing to show, the Ribbon says why and what to do next.

## Move between prompts by keyboard

| Command | Default key |
|---|---|
| Chat Ribbon: Next prompt | `Alt+Shift+Down` |
| Chat Ribbon: Previous prompt | `Alt+Shift+Up` |
| Chat Ribbon: First prompt | `Alt+Shift+Home` |
| Chat Ribbon: Last prompt | `Alt+Shift+End` |
| Chat Ribbon: Go to prompt number... | `Alt+Shift+G` |

The keys work while a Claude Code chat or the Ribbon has focus. They are left alone in editors, the terminal and other input boxes. You can change them in VS Code's Keyboard Shortcuts, or turn them off with `chatRibbon.keyboardShortcuts`. Turning them off keeps the commands in the Command Palette. With nothing selected, Next goes to the first prompt and Previous to the last.

### Scroll the chat to the selected prompt (turn on)

By default the keys and clicks only move the selection in the Ribbon. To also scroll the chat itself, set `chatRibbon.scrollChatByPaste` to `true` in your user or machine settings. The Ribbon then opens the chat's find box and pastes the first words of the prompt into it, then puts your clipboard back. It does this only when the chat is open in an **editor tab** with a title no other chat tab shares. Claude Code's side-bar chat has no find box, so there the selection moves and the status bar tells you to open the chat in an editor tab. If you click into another box during the half second the jump takes, the pasted words can land there; that is why the setting is off by default.

## Chats waiting on you

A second view lists every Claude Code chat on this machine whose last turn ended in a question to you and that has no later message from you. Each row shows the project folder, the label, the first line of the question and how long it has waited. Click a row of a chat that belongs to the open folder to open it in Claude Code (VS Code asks once to allow that). For a chat of another folder, the row copies the `claude --resume` command for a terminal.

- Chats not written for more than `chatRibbon.waitingMaxAgeDays` (14) days are not listed.
- Optional: `chatRibbon.waitingAlert` shows one notification when a chat starts waiting. Off by default. Never a sound.
- The list covers recent chats in which a question was detected; very long last replies cannot be judged and the view says how many.

![Chats waiting on you](images/ribbon-chats-waiting.png)

## Open decisions (turn on)

If you keep questions that need your answer in a file, Chat Ribbon can show them.

1. Set `chatRibbon.decisionFile` to the path of a JSON Lines file (user or machine settings). Format: [docs/decision-file-format.md](docs/decision-file-format.md); sample: [examples/decisions.example.jsonl](examples/decisions.example.jsonl).
2. The **Open decisions** view appears. It shows one question at a time as a card with option buttons (a star marks the recommended one) and a box for your own answer. Answered questions move to a collapsed list.
3. Answering **appends one line** to the file. It never edits or deletes an existing line. The file is re-read first, so a question already answered is not answered twice.
4. With a file set, the **Waiting on you** bar shows that file's open questions. With the setting empty, it shows the questions found in the chat on screen.
5. After you answer, the view shows "Answer saved HH:MM". Whoever reads the answer writes a `read` line and the view then shows "Read by ...". With no such line after `chatRibbon.answerReadTimeoutMinutes` (5) it shows "not read yet".

The extension runs no program to deliver an answer; whoever wrote the question reads the file.

![An open decision card](images/ribbon-decisions.png)

![A decision answered, with the answer saved line](images/ribbon-answered.png)

## Commands

| Command | What it does |
|---|---|
| Chat Ribbon: Refresh | Re-reads the current chat. |
| Chat Ribbon: Pick session | Choose a chat by hand. Choose "Newest session (follow)" to go back to following. |
| Chat Ribbon: Next / Previous / First / Last prompt, Go to prompt number | See "Move between prompts by keyboard". |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `chatRibbon.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `chatRibbon.decisionFile` | empty | Decision file (JSON Lines). Empty hides Open decisions. |
| `chatRibbon.scrollChatByPaste` | `false` | Scroll the chat to the selected prompt (see above). |
| `chatRibbon.followClear` | `true` | Join the chat before a `/clear` into one list (same title, under 30 minutes apart). |
| `chatRibbon.waitingAlert` | `false` | One notification when a chat starts waiting on you. |
| `chatRibbon.waitingMaxAgeDays` | `14` | Older chats are not listed in Chats waiting on you. |
| `chatRibbon.answerReadTimeoutMinutes` | `5` | Minutes to wait for a read line before "not read yet". |
| `chatRibbon.autoRevealDecisions` | `true` | Bring Open decisions into sight when a new question appears. |
| `chatRibbon.keyboardShortcuts` | `true` | The five Alt+Shift keys. |

The old `housePanel.*` setting names are still read; if both names are set, `chatRibbon.*` wins. The settings that choose which files are read or written are taken only from your user or machine settings; a folder's `.vscode/settings.json` cannot change them.

## Privacy

Chat Ribbon works on your computer and makes no network requests. It reads the chat files Claude Code writes (`~/.claude/projects` by default): the whole chat you are looking at, and the end of recent chats to find unanswered questions. Those files can hold confidential text, so keep that in mind with sensitive chats.

- It reads only regular files inside the projects folder (links and junctions that lead out are ignored) and the one decision file you name.
- "Copy message", "Copy reply" and, if you turn on scrolling, the jump commands use the clipboard. Opening a waiting chat of another folder copies `claude --resume <session id>`.
- The only file it ever changes is the decision file, by adding one line per answer.
- The search box text is kept in the panel's saved state on your computer. The "Chat Ribbon" output channel records lengths, file names and error types, not prompt or search text.

## Troubleshooting

- **The Ribbon is empty:** the empty-state message says why: Claude Code not installed, no chats found, projects folder unreadable, or no chat for the open folder. Use **Pick session** for a chat of another folder.
- **It follows the wrong chat:** matching works by tab title. When a title fits several chats, the header says so; use **Pick session**. A side-bar chat has no tab title, so the newest chat is followed.
- **A rename in the middle of a very long chat is missed:** titles are read from the first 256 KiB and last 2 MiB of a chat file. The Ribbon then does not follow that tab; use **Pick session**.
- **The chat does not scroll:** scrolling is off by default and works only for a chat in an editor tab. See "Scroll the chat to the selected prompt".
- **Long chats:** the last 800 prompts and at most 8 MiB of text are shown, and the header says "showing the last N".
- **After a Claude Code update** matching can break, because the Ribbon depends on how Claude Code stores chats and names its tabs.
- **Two windows answering the same decision at once** can both write a line; the later line wins when the file is read.

## Build from source

```
npm ci
npm test
npx @vscode/vsce package
```

Before a push, `npm run prepush` checks the commit authors and runs all tests.

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`.
