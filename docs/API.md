# Chat Ribbon public API, version 1

The public extension `thapliyalatul19.chat-ribbon` (0.3.2 and later) returns this object from `activate()`.
Another extension (an add-on) uses it to add decision rows, question phrases and audit listeners.
This file is the contract. The public build implements it exactly; an add-on may rely on every line.
Plain JavaScript; the shapes below are TypeScript-style notes only.

## Getting the API
```js
// add-on package.json: "extensionDependencies": ["thapliyalatul19.chat-ribbon"]
const ext = vscode.extensions.getExtension('thapliyalatul19.chat-ribbon');
const api = ext && (ext.isActive ? ext.exports : await ext.activate());
if (!api || api.version !== 1) throw new Error('Chat Ribbon 0.3.2 or later is needed (API version 1).');
```
- `api.version` is the number `1`. A later API that removes or changes anything here gets version `2`; additions keep `1`.
- The public extension activates on `onStartupFinished` (and its views), so `ext.activate()` always resolves.

## The object
```ts
interface ChatRibbonApi {
  readonly version: 1;
  registerDecisionSource(source: DecisionSource): vscode.Disposable;
  registerQuestionPhrases(phrases: string[]): vscode.Disposable;
  readonly onDidRender: vscode.Event<{ chatId: string; promptCount: number; waitingCount: number }>;
  readonly onDidSelectPrompt: vscode.Event<{ chatId: string; index: number }>;
  readonly onDidAnswer: vscode.Event<{ sourceId: string; rowId: string; answer: string; ok: boolean }>;
}
```
Every `register*` returns a `Disposable`. Disposing it removes what it added and repaints at once.

## 1. Decision sources
```ts
interface DecisionSource {
  id: string;            // /^[a-z0-9][a-z0-9-]{0,39}$/, unique; 'file' is taken by the built-in source
  label: string;         // shown as the group name in Open decisions, max 60 chars
  list(): DecisionRow[] | Promise<DecisionRow[]>;
  answer(rowId: string, answer: string): { ok: boolean; message?: string } | Promise<{ ok: boolean; message?: string }>;
  drop?(rowId: string): void | Promise<void>;   // shows a "Drop" button on the row when present
  keep?(rowId: string): void | Promise<void>;   // shows a "Keep" button on the row when present
  onDidChange?: vscode.Event<void>;             // fire it when list() would return something new
  run?(rowId: string, onLine: (line: string) => void): Promise<{ ok: boolean; lastLine: string }>;   // RUN on a step card (see below)
  skip?(rowId: string, reason: string): void | Promise<void>;   // "Skip for now" on a step card
}
interface DecisionRow {          // the same fields as one merged record of the decisions file (docs/decision-file-format.md)
  id: string;                    // unique within this source; the ribbon keys every row by (source.id, row.id)
  state: 'open' | 'answered' | 'acted';
  question: string;
  options: Array<string | { key: string; label: string; recommended?: boolean }>;
  asker?: string; asked_at?: string /* ISO */; blocks?: string; note?: string;
  answer?: string | null; answered_at?: string | null; answered_by?: string;
  read_by?: string; read_at?: string;
  chat?: string;                 // session id of the chat that asked; once answered, that chat is left out of Chats waiting on you
  kind?: 'question' | 'step';    // default 'question'
  step?: { title: string; why: string; onScreen?: string; file: string; sha256: string; elevated?: boolean; expectedLastLine?: string };
}
```
The API version stays 1: an older add-on does not send the new fields and an older ribbon ignores them.
- The decisions file named in `chatRibbon.decisionFile` is the built-in source `file`, behind this same interface. With no file set and no other source, the Open decisions view stays hidden as today.
- The Open decisions view and the Waiting on you bar list the `open` rows of every source, grouped by `label`, oldest `asked_at` first within a group. Options are normalised as the file reader does today.
- `answer` gets the option `key`, or the text the user typed. Its `{ ok, message }` is shown as today: `ok:false` shows `message` and keeps the row open.
- `list()` is called when the source fires `onDidChange`, when a view becomes visible, and on the existing 5-second decision tick. It is called at most once per 2 seconds per source.
- **Isolation:** if `list()` throws, rejects or takes longer than 5 seconds, that source shows no rows this round and one line goes to the Chat Ribbon output log (at most once a minute per source). Other sources are not affected. If `answer`, `drop` or `keep` throws or rejects, the user sees "<label>: could not save the answer" and the row stays open.
- Rows are copied and size-capped like file records (text 12,000 chars). A source keeps at most 500 rows: every open row first, then the newest `answered` or `acted` rows (by `answered_at`) for the rest, so many answered rows never push an open question out.
- **Step cards.** A row with `kind: 'step'` and a `step` that has a `title` and a `file` is drawn as a card: the title, `why`, "What you will see: <onScreen>", the file path with a "Show file" link (only for an absolute path that exists), the first 12 characters of `sha256` (the full value in the tooltip) and, when `elevated`, "Needs admin (a Windows prompt will appear)". The card has a RUN button when the source has `run` and "Skip for now" when it has `skip` (it asks for a reason; an empty reason cancels). RUN calls `run(rowId, onLine)`; each `onLine` text goes to the card (the last 20 lines are kept). `{ ok: true }` shows "Done <time>" and folds the card 2 seconds later; `{ ok: false, lastLine }` shows "Failed: <lastLine>" and turns RUN on again; a throw or reject is a failure with the error message. One run at a time per row. The ribbon never runs a file itself and reads `file` only to check that it exists; the page names a row, never a path.

## 2. Question phrases
`registerQuestionPhrases(phrases)` adds phrases to the "Possible question" check (Chats waiting on you, Waiting on you bar).
- Today a reply counts when its last text line ends in `?`. With phrases, it also counts when that last line contains a phrase: case-insensitive, whole words, the same rule the add-on's own list uses.
- Up to 200 phrases per call, each 1-80 characters; longer or empty ones are skipped. Several calls add up; each Disposable removes its own phrases.

## 3. Events
- `onDidRender` fires after the Ribbon view draws a chat. `chatId` = the chat's session id (its transcript file name without `.jsonl`). `promptCount` = prompts shown; `waitingCount` = open rows in the Waiting on you bar.
- `onDidSelectPrompt` fires when the user selects a prompt (click or keys). `index` is 0-based in the shown list.
- `onDidAnswer` fires after any source's `answer` returns, with the source id, row id, the answer text and `ok`.
- A listener that throws is caught and logged; it never stops the ribbon. The public code writes nothing for these events.

## 4. Views of an add-on
No API call. The view container id is **`chatRibbon`** (activity bar). An add-on adds a view there in its own package.json:
```json
"contributes": { "views": { "chatRibbon": [ { "id": "myAddon.someView", "name": "Some view", "type": "webview" } ] } }
```
Existing public view ids: `chatRibbon.promptRail` (Ribbon), `chatRibbon.decisions` (Open decisions), `chatRibbon.waiting` (Chats waiting on you).

Keep text boxes out of a view in this container. The five ribbon keys stay on while this container is open (since 0.3.8), and
VS Code reports a text box in an add-on's page the same way as the Claude Code chat box, so the keys would move the ribbon
while someone types there. A view with a text box belongs in the add-on's own container.

## 5. Not in version 1
Self-update, writing any file for the add-on, reading any path the add-on names. The public extension still reads only the projects folder and the one decisions file.
