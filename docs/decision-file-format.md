# Decision file format

The **Open decisions** view and the **Waiting on you** bar read one file. You choose it with the setting
`chatRibbon.decisionFile` (an absolute path). With the setting empty the view is hidden and the bar is not drawn.

Any program or person can write the file. The panel only reads it and, when you answer a question, appends one line to it.
It makes no network request and runs no other program.

## The file

JSON Lines: one JSON object per line, UTF-8. A line that is not valid JSON, or has no `id`, is skipped.

The file is **append-only**. Several lines may describe the same `id`; they are merged in file order, and a field in a later line
replaces the same field from an earlier one. So you ask a question with one line, and a later line only needs the fields that changed.

## Fields

| Field | Type | Used for |
|---|---|---|
| `id` | string, required | Names the decision. Lines with the same `id` are one decision. |
| `state` | `"open"`, `"answered"` or `"acted"` | Default `open`. See below. |
| `question` | string | The text shown on the card. A decision with no question text is not shown. |
| `asker` | string, free text | Who is asking (a program, a person, a job name). Shown on the card. |
| `asked_at` | ISO 8601 time | Sorts oldest first; shown as "asked ...". |
| `blocks` | string | What the question is holding up. Shown as "Blocks: ...". |
| `options` | list | Buttons. Each item is a string, or `{"key": "...", "label": "...", "recommended": true}`. `recommended` puts a star on it. |
| `answer` | string | The answer. The panel writes the option's label, or your own text. |
| `answered_at` | ISO 8601 time | When it was answered. |
| `answered_by` | string | The panel writes `chat-ribbon`. |
| `acted_at` | ISO 8601 time | When the answer was carried out. |
| `by` | string | Only on a **read** line: who consumed the answer (a program or a person). |
| `at` | ISO 8601 time | Only on a **read** line: when it was read. |
| `note` | string | Free text. Not shown. |

## States

- **open**: waiting for you. Shown on a card and in the bar, oldest first.
- **answered**: you (or a program) gave an answer. Moves to the collapsed "Answered or acted on" list. A later `read` line tells the view the answer arrived.
- **acted**: the answer was carried out. Only a program or person other than the panel writes this state; the panel never does.

## Answer delivered: sent, then read

An answer has two steps, and the file is the only channel for both.

1. **Sent.** The panel appends the `answered` line (see below). The view then shows **Answer saved HH:MM**.
2. **Read.** Whoever consumes the answer (the program that asked, or a person) appends one more line after it has read the answer:

```
{"id":"demo-1","state":"read","by":"export-job","at":"2026-03-02T09:20:40.000Z"}
```

The view then shows **Read by export-job HH:MM**. A `read` line never changes the decision's state: it stays `answered` (or `acted`).
If no `read` line appears within the time set by `chatRibbon.answerReadTimeoutMinutes` (default 5 minutes), the view shows
**not read yet** in the warning colour and counts such answers above the "Answered or acted on" list. A decision whose state is
`acted` counts as read. The panel never writes a `read` line itself: it only reports what the file says. There is no message
system and no network; if nobody writes the line, the view says so.

The file `examples/decisions-delivery.example.jsonl` shows one answer that was read and one that was not.

## What answering does

Clicking an option, or sending your own text, appends one line:

```
{"id":"demo-1","state":"answered","answer":"Publish with a warning note","answered_at":"2026-03-02T09:20:11.000Z","answered_by":"chat-ribbon"}
```

Before writing, the panel re-reads the file. Only a decision that is still `open` can be answered; if another writer got there first
the panel writes nothing and tells you. The answer is limited to 12,000 characters.

## Worked example

The file `examples/decisions.example.jsonl` holds three invented questions. Read top to bottom:

1. `demo-1` is asked with two options; the first is recommended.
2. `demo-2` is asked with three plain-string options.
3. `demo-3` is asked, then a second line answers it, then a third line records that it was acted on. Its merged state is `acted`.

Set `chatRibbon.decisionFile` to the path of a copy of that file to try it. The answer you give is appended to your copy.
