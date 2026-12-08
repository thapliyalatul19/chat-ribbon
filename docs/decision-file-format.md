# Decision file format

The **Open decisions** view and the **Waiting on you** bar read one file. You choose it with the setting
`housePanel.decisionFile` (an absolute path). With the setting empty the view is hidden and the bar is not drawn.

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
| `answered_by` | string | The panel writes `house-panel`. |
| `acted_at` | ISO 8601 time | When the answer was carried out. |
| `note` | string | Free text. Not shown. |

## States

- **open**: waiting for you. Shown on a card and in the bar, oldest first.
- **answered**: you (or a program) gave an answer. Moves to the collapsed "Answered or acted on" list.
- **acted**: the answer was carried out. Only a program or person other than the panel writes this state; the panel never does.

## What answering does

Clicking an option, or sending your own text, appends one line:

```
{"id":"demo-1","state":"answered","answer":"Publish with a warning note","answered_at":"2026-03-02T09:20:11.000Z","answered_by":"house-panel"}
```

Before writing, the panel re-reads the file. Only a decision that is still `open` can be answered; if another writer got there first
the panel writes nothing and tells you. The answer is limited to 12,000 characters.

## Worked example

The file `examples/decisions.example.jsonl` holds three invented questions. Read top to bottom:

1. `demo-1` is asked with two options; the first is recommended.
2. `demo-2` is asked with three plain-string options.
3. `demo-3` is asked, then a second line answers it, then a third line records that it was acted on. Its merged state is `acted`.

Set `housePanel.decisionFile` to the path of a copy of that file to try it. The answer you give is appended to your copy.
