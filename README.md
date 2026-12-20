<img src="images/v4/banner.png" width="100%" alt="Chat Ribbon for Claude Code. Find your prompts. See what needs your answer. A searchable timeline of your Claude Code chat, with questions waiting on you and turn details, in VS Code or Cursor. Available on the VS Code Marketplace, for Cursor on Open VSX, and on GitHub. Local only, no network requests, open source. Right: a VS Code window with the Chat Ribbon in the side bar, a Waiting on you bar pinned at the top and the selected prompt, beside the same Claude Code chat.">

# Chat Ribbon for Claude Code

**Find your prompts. See what needs your answer.** A searchable timeline of your Claude Code chat in the side bar of VS Code or Cursor, with the questions waiting on you and the details of each turn.

**[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=thapliyalatul19.chat-ribbon)** · **[Install for Cursor (Open VSX)](https://open-vsx.org/extension/thapliyalatul19/chat-ribbon)** · [Website](https://extensions.flowmarshal.ai/chat-ribbon/) · [View on GitHub](https://github.com/thapliyalatul19/chat-ribbon) · [Features](#features) · [Getting started](#getting-started) · [Privacy](#privacy-and-security)

[![Marketplace version](https://vsmarketplacebadges.dev/version-short/thapliyalatul19.chat-ribbon.png)](https://marketplace.visualstudio.com/items?itemName=thapliyalatul19.chat-ribbon) [![VS Code 1.85 or later](https://img.shields.io/badge/VS%20Code-1.85%2B-1f6feb)](https://code.visualstudio.com/) [![Open VSX version](https://img.shields.io/open-vsx/v/thapliyalatul19/chat-ribbon?label=Open%20VSX&color=1f6feb)](https://open-vsx.org/extension/thapliyalatul19/chat-ribbon) [![Works in Cursor](https://img.shields.io/badge/Cursor-tested%203.35-1f6feb)](https://open-vsx.org/extension/thapliyalatul19/chat-ribbon) [![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-1f6feb)](LICENSE)

Local only · No network requests · Open source

More tools: [Coding Agent Devtools](https://github.com/thapliyalatul19/coding-agent-devtools) — nine developer tools that inspect the coding agent itself: hooks, permissions, skills, plugins, sign-ins and its changes.

![Searching the chat for "tax": the matching prompt and reply stay, the word is highlighted, and a counter shows 1 of 4](images/v4/search.png)

*Search a long chat: the words are highlighted and a counter steps through the matches. The banner and the feature pictures show the default setup, with no decision file. Sample data.*

> **Good to know:** Chat Ribbon needs the Claude Code extension, in VS Code or Cursor. Clicking a prompt selects it in the Ribbon; it also scrolls the Claude Code chat itself to the prompt (on by default since 0.3.15, needs the chat in an editor tab; turn off with `chatRibbon.scrollChatByPaste`). Chat Ribbon runs on your computer: no network requests, no telemetry. It is unofficial and not affiliated with Anthropic.

## Features

- **Prompt timeline.** Each prompt with its time and the start of the reply. Click one, or step with `Alt+Shift+Down` and `Alt+Shift+Up`.
- **Search a long chat.** Type words: only the prompts whose prompt or reply contains all of them stay, highlighted, with a counter.
- **Questions waiting on you.** **Answer requested** is a question from Claude Code's own question menu. **Possible question** is a reply that ends in a question mark: a guess from the text. Both stay pinned at the top until you answer in the chat.
- **Details of one prompt.** How long it took, how it ended, the tools used and the files changed. Copy the prompt or the reply.
- **Chats waiting on you.** Other Claude Code chats whose last turn ended in a question, with how long each has waited.
- **Chat navigation and one-click answers, on by default.** Click a prompt to scroll the Claude Code chat itself to it, and click an option on a waiting chat to send that answer. Needs the chat in an editor tab. Turn off with `chatRibbon.scrollChatByPaste`.

![An Answer requested card: "Should sales tax be applied before or after discounts?" with the options After discounts and Before discounts, and Waiting on you](images/v4/question.png)

*A question from Claude Code's question menu, pinned until you answer. You answer in the chat: its question box has the same options. Sample data.*

![Details of one prompt: took 2 min 30 s, ended answered, tools Edit x2, Read x2, Bash x1, files src/tax.ts and src/invoice.ts edited](images/v4/details.png)

*What happened in one turn. Sample data.*

![Chats waiting on you: invoice-api with an answer requested, waited 39 min; docs-site and invoice-tool with a possible question](images/v4/waiting.png)

*Other chats that may need your attention. Sample data.*

## Getting started

Requirements:

- VS Code 1.85 or later, or Cursor, on Windows, macOS or Linux. Tested in Cursor 3.35.
- The Claude Code extension (it installs in VS Code and in Cursor). Chat Ribbon does not install it for you; without it, the Ribbon says so.

Steps:

1. Install **Chat Ribbon for Claude Code** from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=thapliyalatul19.chat-ribbon) or the Extensions view, or from a terminal with `code --install-extension thapliyalatul19.chat-ribbon`. You can also download the `.vsix` from the [GitHub releases](https://github.com/thapliyalatul19/chat-ribbon/releases) and run **Extensions: Install from VSIX...**.
   In Cursor: open the Extensions view and search for **Chat Ribbon for Claude Code** (or the publisher name `thapliyalatul19`), or run `cursor --install-extension thapliyalatul19.chat-ribbon`. Cursor installs it from the [Open VSX Registry](https://open-vsx.org/extension/thapliyalatul19/chat-ribbon).
2. Open a Claude Code chat, or start a new one.
3. Click the Chat Ribbon icon in the activity bar. Your prompts, replies and waiting questions appear with no setup: no decision file or other configuration is needed.

If the wrong chat shows, run **Chat Ribbon: Pick session** from the Command Palette.

## Privacy and security

- **Network:** none. Chat Ribbon makes no network requests. Opening a waiting chat uses a `vscode://` link to Claude Code, not a browser.
- **Files it reads:** the chat files Claude Code writes (`~/.claude/projects` by default). For the chat shown, it reads at most the last 24 MiB, again when the file changes and every 5 seconds while the view is open. To find chats waiting on you, it checks the end of each recent chat file of every project every 10 seconds (every 30 seconds when the view is closed), at most 96 MiB per check, even when you have not opened the view. It also reads Claude Code's session files in `~/.claude/sessions`, the decision file and the permission folder if you set them, and checks whether a chat's process is still running (without sending it a signal). These chat files can hold confidential text; it shows them only in your VS Code.
- **What it changes:** of your chat and decision data, only the decision file, by adding one line per answer; chat files are never written. If you set `chatRibbon.update.folder`, a click on **Update** installs a newer `.vsix` from that folder, so point it only at a folder you trust. It writes to the clipboard when you use a Copy button, copy a resume command, or use scroll-by-paste. It keeps the last window you used in VS Code's storage for this extension.
- **Telemetry:** none. The output log records lengths, file names and error types, never prompt or search text. An error message can include a file path.
- The settings that choose which files are read or written are taken only from your user or machine settings; a folder's `.vscode/settings.json` cannot change them.

## Companion extension

<a href="https://marketplace.visualstudio.com/items?itemName=thapliyalatul19.claude-status-strip"><img src="images/v4/companion-strip.png" width="600" alt="Status Strip for Claude Code: usage limits, reset countdowns and context left, beside your chat."></a>

[Status Strip for Claude Code](https://marketplace.visualstudio.com/items?itemName=thapliyalatul19.claude-status-strip) ([Open VSX for Cursor](https://open-vsx.org/extension/thapliyalatul19/claude-status-strip), [GitHub](https://github.com/thapliyalatul19/claude-status-strip)) shows your Claude Code 5-hour and weekly usage, reset countdowns and the context left in your chat. The two work on their own; neither needs the other.

---

## Reference

## Understanding the Ribbon

![The Ribbon with numbered labels: the chat it follows, pick another chat, search, each prompt with its time, the start of the reply, copy buttons, details, and chats waiting on you](images/v2/annotated.png)

*Each part of the Ribbon. Sample data.*

### Which chat it shows

The header says which chat is shown: `Following` (picked from the chat tab you focused), `Selected` (you chose it with **Pick session**) or `Saved chat` (not written for 30 minutes). Matching works by tab title. When a title fits several chats or none, the header says so; use **Pick session**. A chat in the side bar has no tab title, so the newest chat is followed.

### Questions waiting on you

- A question from Claude Code's own question menu is labelled **Answer requested**.
- A line of a reply that ends in a question mark is labelled **Possible question**. This is a guess from the text.
- Both stay pinned at the top until you answer in the Claude Code chat.

### Moving around

- Clicking a prompt, or the keys, selects it in the Ribbon. It also scrolls the Claude Code chat to it (setting `chatRibbon.scrollChatByPaste`, on by default since 0.3.15). This works when the chat is open in an editor tab; it uses the chat's find box and the clipboard, and puts your clipboard back afterwards. The **Jump to in chat** button and answering a waiting chat by clicking an option use the same setting. Because VS Code does not tell an extension where the keyboard focus is, a click elsewhere in the half second this takes can send the paste there; turn the setting off if that worries you.
- In search, **Enter** goes to the next hit, **Shift+Enter** to the previous one, **Escape** clears.
- Very long replies are folded, with **Show more**.

![Searching the chat: typing a word keeps the matching prompts and steps through them](images/v4/search.gif)

*Search and step between the matching prompts. Sample data.*

![Stepping from prompt to prompt with the keyboard](images/v2/keys.gif)

*Step from prompt to prompt with `Alt+Shift+Down`. Sample data.*

### Chats waiting on you

- A chat is listed when its last turn ended in a question to you. Chats older than 14 days are left out (`chatRibbon.waitingMaxAgeDays`).
- A running chat that has stopped on a tool call with no result for 15 seconds or more is listed as **May be waiting for permission**, with the tool. This is a guess: a long-running tool looks the same in the chat file. With `chatRibbon.permissionWaitFolder` set to a folder a Claude Code hook writes to, such a chat is listed only when its file says so, as **Waiting for permission** ([file format and example hook](docs/permission-wait-folder.md)).
- Click a chat of the folder you have open to open it. For a chat of another folder, the click copies the command that resumes it; paste it in a terminal opened in that folder.

### Open decisions (optional)

![Open decisions: one question at a time, with option buttons, a star on the recommended one, and a Send answer button](images/v2/decisions.png)

*Open decisions, only when you set a decision file. Sample data.*

Keep questions that need your answer in a file, and Chat Ribbon shows them one at a time, with option buttons (a star marks the recommended one) and a box for your own answer. **Send answer** appends one line to the file and never changes an existing line. Set `chatRibbon.decisionFile` in your user settings to a JSON Lines file. Format: [docs/decision-file-format.md](docs/decision-file-format.md); sample: [examples/decisions.example.jsonl](examples/decisions.example.jsonl). With a decision file set, the pinned bar lists that file's open decisions.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `chatRibbon.projectsDir` | empty | Claude Code projects folder. Empty means `~/.claude/projects`. |
| `chatRibbon.decisionFile` | empty | Decision file (JSON Lines). Empty hides Open decisions. |
| `chatRibbon.scrollChatByPaste` | `true` | Scroll the chat itself to the selected prompt and send a clicked answer (chat in an editor tab only). |
| `chatRibbon.followClear` | `true` | Join the chat before a `/clear` into one list. |
| `chatRibbon.waitingAlert` | `false` | One notification when a chat starts waiting on you. |
| `chatRibbon.waitingMaxAgeDays` | `14` | Older chats are not listed in Chats waiting on you. |
| `chatRibbon.permissionWaitFolder` | empty (off) | Folder where a Claude Code hook records permission prompts ([format](docs/permission-wait-folder.md)). When set, a running tool call is listed only when such a file says it waits for permission. |
| `chatRibbon.answerReadTimeoutMinutes` | `5` | After you answer a decision, minutes to wait for a `read` line in the decision file before the view says "not read yet". |
| `chatRibbon.autoRevealDecisions` | `true` | Bring Open decisions into sight when a new question appears. |
| `chatRibbon.revealScope` | `chat-windows` | Which window brings Open decisions into sight: `chat-windows`, `this-window` or `all`. |
| `chatRibbon.update.folder` | empty (off) | A folder with new builds named `chat-ribbon-x.y.z.vsix`. When a newer one is there, an Update button installs it and starts it at once, with no window reload. |
| `chatRibbon.update.allowPrerelease` | `false` | Also offer builds whose version has a tag, such as `0.4.0-beta.1`. |
| `chatRibbon.hideEmptySections` | `true` | Hide Open decisions and Chats waiting on you while they are empty. |
| `chatRibbon.keyboardShortcuts` | `true` | Turns the default Alt+Shift keys on or off. |

A window still running 0.3.4 or older uses that version's Update button, which reloads the window; after the first move to 0.3.5 or later, run **Developer: Restart Extensions** once in each window before you click Update.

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
| Update Chat Ribbon (with `chatRibbon.update.folder`) | none |

The keys work while a Claude Code chat or the Ribbon has focus. Change them in Keyboard Shortcuts (VS Code or Cursor).

## Known limitations

- Long chats: the last 800 prompts and at most 8 MiB of text are shown; the header says "showing the last N".
- Matching a chat to its tab works by title, so two chats with the same title need **Pick session**.
- "Possible question" and "May be waiting for permission" are guesses, as described above.
- In Cursor the side bar shows a few icons and keeps the rest under a small arrow: the Chat Ribbon icon can be there.
- Chat Ribbon reads Claude Code's chat file format. After a Claude Code update, matching can break until Chat Ribbon is updated.

## Troubleshooting

- **The Ribbon is empty:** the message says why (Claude Code not installed, no chats found, projects folder unreadable, no chat for the open folder). Use **Pick session** for a chat of another folder.
- **It follows the wrong chat:** use **Pick session**.

## Support

Questions and bug reports: [GitHub Issues](https://github.com/thapliyalatul19/chat-ribbon/issues). To report a security problem privately, see `SECURITY.md`. Other extensions can add to the Ribbon through its API ([docs/API.md](docs/API.md)).

To build from source: `npm ci`, `npm test`, `npx @vscode/vsce package`.

If Chat Ribbon is useful to you, a star on GitHub or a note in [GitHub Issues](https://github.com/thapliyalatul19/chat-ribbon/issues) helps others find it.

## Licence

Apache License 2.0. See `LICENSE` and `NOTICE`.

This is an independent, community-developed extension. It is not affiliated with or endorsed by Anthropic. Claude Code is named to describe compatibility.
