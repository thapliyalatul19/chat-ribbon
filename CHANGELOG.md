# Changelog

## 0.2.0

- One scroll for the rail: no box inside a reply scrolls by itself. A long reply is shown whole; only a reply over about three screens is folded to two (Show more / Show less), and the fold clips, it never scrolls.
- The rail redraws only when the transcript changed, patches the page one turn at a time, and keeps your place when you scroll up while new turns arrive. The Newest button says how many are new ("3 new").
- A menu question that you answered by typing in the chat is closed by your next message instead of staying open for ever.
- New, optional: **Open decisions** view and **Waiting on you** bar from a JSON Lines decision file (setting `housePanel.decisionFile`, format in `docs/decision-file-format.md`). The view is hidden until the setting names a file. Answering appends one line to that file; a question already answered is not answered again.
- Tests: decision file (read, merge, answer, hidden when unset), rail layout and scroll at 390 and 1280 px in headless Chrome, Open decisions view, with red arms. The rail page tests print SKIPPED when no browser is found.

## 0.1.0

First public release. Prompt rail side panel for Claude Code sessions: your prompts, the first line of each reply and open questions pinned on top. Click an option on a pinned question to scroll the chat to it; "Jump to in chat" finds a message in the chat. No network access. Unofficial and not affiliated with Anthropic.
