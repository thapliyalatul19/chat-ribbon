# Changelog

## 0.3.15

- **Jump to the chat and answering by clicking are on by default.** Clicking a prompt scrolls the Claude Code chat to it, and clicking an option on a waiting chat sends that answer, with nothing to turn on. Both use the setting `chatRibbon.scrollChatByPaste`, which was off by default before. Turn it off if you do not want the extension to paste into the chat; a setting you already chose is kept.

## 0.3.14

- No change in behaviour. The extension has a website, https://extensions.flowmarshal.ai/chat-ribbon/, with the install links for every store; the listing's homepage link points to it.

## 0.3.13

- No change in behaviour. The store page: the install steps cover Cursor, the banner lists the VS Code Marketplace, Cursor (Open VSX) and GitHub together, and wording that named only VS Code now names both editors.

## 0.3.12

- No change in behaviour. The store page now says the extension works in VS Code and Cursor, and has an install link for Cursor (the Open VSX Registry).
- New keyword `cursor`.

## 0.3.11

- On a fresh install the three sections start at different heights (the conversation 6 parts, Open decisions 3, Chats waiting on you 2) instead of an equal third each, so the conversation is not squeezed when all three are showing. A panel you have already resized keeps its sizes.
- Works in Cursor. A click on a chat in "Chats waiting on you" now opens that chat in the editor you are in. Before, the address always started with `vscode://`, so in Cursor (and other editors built on VS Code) the click opened VS Code instead.
- Tested in Cursor 3.35 with Claude Code 2.1.351: the ribbon, the two lists and the keys load with no errors.
- New check in `tests/test-waiting.js` for an editor with its own address scheme; it fails when the fix is taken out.

## 0.3.10

- A waiting menu question no longer looks answerable in the ribbon. Its options were drawn as buttons, but the ribbon cannot press Claude Code's question box, and with "scroll the chat" off (the default) a click did nothing and said nothing. Now the options are plain labels and the card says "Answer in the chat. The ribbon cannot press the chat's question box". When scrolling the chat is on, one button, "Go to this question in the chat", scrolls to the question.
- New test `tests/test-menu-answer.js` (13 checks, with a mutant that draws the options as buttons again).

## 0.3.9

- No change in behaviour. The code is the same as 0.3.8; only the store page changed.
- New README top: a banner with a real capture of the Ribbon beside a Claude Code chat (no decision file, so it shows what a new user sees), the same words as text, a Marketplace link and three badges. The first lines say that clicking a prompt selects it in the Ribbon, and that scrolling the Claude Code chat is optional, off by default and needs an editor tab. Then features with pictures, getting started with the `code --install-extension` line, privacy and the companion extension; the full reference follows.
- New pictures in `images/v4/`, all real captures with sample data: search with its counter, a question from Claude Code's question menu, the details of one turn, chats waiting on you, and a search animation. Every caption says "Sample data".
- The commands table lists Update Chat Ribbon.
- A companion section links to Status Strip for Claude Code.
- Getting started also names the `.vsix` on the GitHub releases page.
- New icon in the same blue family as Status Strip: a timeline rail with three rows, the top row bright. 256 px.
- Store metadata: categories AI, Chat and Other; 22 keywords; a shorter description; a dark blue banner colour.

## 0.3.8

- Chats waiting on you comes back when a chat starts waiting again. Until now, once the list had emptied and the view had hidden itself, it stayed hidden (and the title kept saying "waiting 0") until the window was reloaded.
- An add-on that shows its own view inside the Chat Ribbon no longer switches the five ribbon keys off in a side-bar Claude Code chat. Without an add-on nothing changes.
- "Jump to in chat" pastes nothing when another program changes the clipboard in the half second between the copy and the paste; the status bar says so and you can jump again.

## 0.3.7

- New setting `chatRibbon.permissionWaitFolder`: when a Claude Code hook records permission prompts in that folder, Chats waiting on you lists a chat as "Waiting for permission" only when its file says so, so a long tool run is no longer listed. Empty (the default) keeps the 0.3.6 behaviour.

## 0.3.6

- Chats waiting on you also lists a running chat that has stopped on a tool call with no result for 15 seconds or more, as "May be waiting for permission", with the tool and what it wants to run. A long-running tool looks the same in the chat's file, so some of these rows are not permission prompts.

## 0.3.5

- The Update button installs a newer build and starts it at once, with no window reload, so chats in the window keep running.

## 0.3.4

- Open decisions now says what is working when nothing is waiting: it names the sources (for example "Nothing is waiting on you (Ops queue).") instead of "No decision file is set." when only another extension supplies questions.
- Clicking an answer shows at once: the option is filled in, the buttons go off, the header says "Answered: <option> <time>", and the card folds two seconds after the answer is saved. A refused answer undoes this and shows the message.
- Open decisions and Chats waiting on you are hidden while empty (setting `chatRibbon.hideEmptySections`, on by default) and come back when a row arrives. The Ribbon title shows "decisions N · waiting M".
- A new decision is brought into sight only in a window that holds a Claude Code chat (setting `chatRibbon.revealScope`: `chat-windows`, `this-window` or `all`), not in every window.
- Decision rows of kind `step` are drawn as a card with the file, its checksum, a RUN button and "Skip for now". The add-on API stays version 1; the new row fields and the optional `run` and `skip` are in docs/API.md.
- Chats waiting on you lists only chats that are running now and hides chats whose question was answered.
- An Update button appears when a newer build is in the folder named by chatRibbon.update.folder; one click installs it and reloads this window.

## 0.3.3

- The Open decisions view now also comes into sight when another extension adds a new question.
- Question phrases are found even when the line puts them in quotes or bold.

## 0.3.2

- Other extensions can add decision sources, question phrases and listeners through a public API, version 1 (docs/API.md).

## 0.3.1

- The Ribbon view shows the installed version.

## 0.3.0

Chat Ribbon adds a timeline of your Claude Code chat to the VS Code sidebar: your prompts and Claude's replies with the time of each prompt, search, and the questions Claude is waiting on pinned at the top.

- **Keyboard:** next, previous, first and last prompt and go to prompt number (`Alt+Shift` with Down, Up, Home, End, G). They work while a Claude Code chat or the Ribbon has focus.
- **Search:** filter prompts by words in the prompt or reply, with highlight, "n of N", Enter and Shift+Enter to step.
- **Time** on every prompt, and **Details** on each prompt: how long it took, how it ended, tools used, files edited.
- **Chats waiting on you:** the Claude Code chats whose last turn ended in a question to you, and how long each has waited.
- **Answer status:** with the optional decision file, the view shows "Answer saved", then "Read by ..." or "not read yet".
- The header says how the chat was chosen (Following, Selected, Saved chat, or pick one), and empty states say what to do next.

Scrolling the chat to the selected prompt is off by default. To turn it on, set `chatRibbon.scrollChatByPaste` to `true`; it works for a chat open in an editor tab.

Privacy: no network requests. It reads the chat files Claude Code writes on your machine, sends no prompt and does not type into the chat's message box. The only file it changes is the optional decisions file, by adding one line per answer.

## 0.2.0

- One scroll for the rail: no box inside a reply scrolls by itself. A long reply is shown whole; only a reply over about three screens is folded to two (Show more / Show less), and the fold clips, it never scrolls.
- The rail redraws only when the transcript changed, patches the page one turn at a time, and keeps your place when you scroll up while new turns arrive. The Newest button says how many are new ("3 new").
- A menu question that you answered by typing in the chat is closed by your next message instead of staying open for ever.
- New, optional: **Open decisions** view and **Waiting on you** bar from a JSON Lines decision file (setting `chatRibbon.decisionFile`, format in `docs/decision-file-format.md`). The view is hidden until the setting names a file. Answering appends one line to that file; a question already answered is not answered again.
- Tests: decision file (read, merge, answer, hidden when unset), rail layout and scroll at 390 and 1280 px in headless Chrome, Open decisions view, with red arms. The rail page tests print SKIPPED when no browser is found.

## 0.1.0

First version. Prompt rail side panel for Claude Code sessions: your prompts, the first line of each reply and open questions pinned on top. Click an option on a pinned question to scroll the chat to it; "Jump to in chat" finds a message in the chat. No network access. Unofficial and not affiliated with Anthropic.
