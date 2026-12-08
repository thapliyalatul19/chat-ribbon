# Changelog

## 0.3.0

- **Renamed from House Panel to Chat Ribbon for Claude Code.** Settings are now `chatRibbon.*`; the old `housePanel.*` keys are still read (the new key wins when both are set). The main view is called Ribbon (was Prompt rail), commands start with "Chat Ribbon:", the assistant avatar in the sample pages is a neutral grey circle, and `answered_by` in an answered decision line is now `chat-ribbon`. New icon.
- **Keyboard:** commands and default keys for next, previous, first and last prompt and go to prompt number (`Alt+Shift` with Down, Up, Home, End or G, only while a Claude Code chat, in an editor tab or a side bar, or the rail has focus). The rail selection moves and a chat in an editor tab scrolls to the prompt (a side-bar chat has no find box: nothing is typed there and the status bar says to open the chat in an editor tab); quick presses are queued. On a chat joined across `/clear` the rail selects older prompts but cannot scroll the chat to them.
- **Search and time:** a search box that filters by words in the prompt or the reply, highlights them, shows "n of N", Enter / Shift+Enter step through hits, Escape clears. Every prompt shows when it was sent (time today, date and time before; tooltip has the full local date and time).
- **Details:** each prompt can expand to show how long the turn took, how it ended, the tools used and the files edited or written (relative to the workspace folder). Collapsed at first; click or Right arrow opens it.
- **Chats waiting on you:** a new view listing every Claude Code chat on the machine whose last turn ended in a question and has no later message, from Claude Code's own transcript files only (tail reads, cached, at most one scan per 10 s). Click opens a chat of the open folder through Claude Code's own address; for any other it copies the resume command. Optional notification (`chatRibbon.waitingAlert`, off by default).
- **Answer delivered:** the optional decision file gets a `read` line (written by whoever consumes the answer); the Open decisions view shows "Answer saved", then "Read by ... HH:MM", or "not read yet" after `chatRibbon.answerReadTimeoutMinutes`. The Open decisions section now opens by itself on a new open question and collapses when the last one is answered.
- The selected prompt and the current search hit sit just below the header and the "Waiting on you" bar; in a view too short for the bar, the bar scrolls with the page.
- **The header says how the chat was chosen:** "Following", "Selected", "Saved chat", "Several chats match - pick one" or "No chat matches - pick one". When no chat belongs to the open folder, another folder's chat is no longer followed by itself; pick it from the list.
- **Empty states** say which case it is (Claude Code not installed, no chats, projects folder unreadable, no chat for the open folder) and what to do next.
- **Question labels:** "Answer requested" for a menu question, "Possible question" for a reply ending in a question mark.
- **Waiting on you without a decision file:** the bar shows the questions found in the chat on screen (unchanged behaviour; the setting text and README now say so).
- **Privacy:** the output log no longer records searched text or tab titles. `chatRibbon.projectsDir` and `chatRibbon.decisionFile` are read from user or machine settings only, never from a folder's settings.
- Tests: 539 checks, each feature with a red arm, including tests that start the extension and fire every command and view; page checks at 390 and 1280 px; a no-network test of the source and of every page's content policy. New optional settings are listed in the README.

## 0.2.0

- One scroll for the rail: no box inside a reply scrolls by itself. A long reply is shown whole; only a reply over about three screens is folded to two (Show more / Show less), and the fold clips, it never scrolls.
- The rail redraws only when the transcript changed, patches the page one turn at a time, and keeps your place when you scroll up while new turns arrive. The Newest button says how many are new ("3 new").
- A menu question that you answered by typing in the chat is closed by your next message instead of staying open for ever.
- New, optional: **Open decisions** view and **Waiting on you** bar from a JSON Lines decision file (setting `chatRibbon.decisionFile`, format in `docs/decision-file-format.md`). The view is hidden until the setting names a file. Answering appends one line to that file; a question already answered is not answered again.
- Tests: decision file (read, merge, answer, hidden when unset), rail layout and scroll at 390 and 1280 px in headless Chrome, Open decisions view, with red arms. The rail page tests print SKIPPED when no browser is found.

## 0.1.0

First public release. Prompt rail side panel for Claude Code sessions: your prompts, the first line of each reply and open questions pinned on top. Click an option on a pinned question to scroll the chat to it; "Jump to in chat" finds a message in the chat. No network access. Unofficial and not affiliated with Anthropic.
