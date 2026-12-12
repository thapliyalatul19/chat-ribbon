# Permission-wait folder

A chat's transcript cannot tell a permission prompt from a long tool run. A Claude Code hook can. Set
`chatRibbon.permissionWaitFolder` (user or machine settings) to the full path of a folder your hook writes to.
`~` and environment variables are not expanded. Empty turns the feature off.

## File format

One file per chat: `<folder>/<session_id>.json`, UTF-8 JSON.

```json
{
  "session_id": "00000000-0000-4000-8000-000000000000",
  "state": "awaiting-permission",
  "at": "2026-01-01T12:00:00.000Z",
  "message": "Claude needs your permission to use Bash",
  "transcript_path": "/home/you/.claude/projects/-home-you-app/00000000-0000-4000-8000-000000000000.jsonl",
  "source": "Notification"
}
```

Chat Ribbon reads `state` (must be `awaiting-permission`), `at` (ISO time, UTC) and `message` (shown in the row's
tooltip). The other fields are for your own use. A file over 64 KB, or one that cannot be read or parsed, counts as
absent.

## When the wait ends

The wait is live only while `at` is not older than the last write of the chat's transcript. Answering the prompt lets
the tool run, and its result is written to the transcript, so nothing has to delete the file.

The row is shown only for a chat that is running and whose transcript ends in a tool call with no result.

## Example hook

A `Notification` hook receives JSON on standard input. Save this as `permission-wait.js`, set `FOLDER`, and use the
same path for the setting.

```js
const fs = require('fs'), path = require('path');
const FOLDER = '/full/path/to/permission-wait';

let input = '';
process.stdin.on('data', d => { input += d; }).on('end', () => {
  const h = JSON.parse(input);
  // Notifications are also sent for other reasons, such as an idle prompt.
  if (!/permission/i.test(h.message || '') || !/^[\w-]+$/.test(h.session_id || '')) return;
  fs.mkdirSync(FOLDER, { recursive: true });
  fs.writeFileSync(path.join(FOLDER, h.session_id + '.json'), JSON.stringify({
    session_id: h.session_id, state: 'awaiting-permission', at: new Date().toISOString(),
    message: h.message, transcript_path: h.transcript_path, source: h.hook_event_name,
  }));
});
```

Register it in your Claude Code `settings.json`:

```json
{
  "hooks": {
    "Notification": [
      { "hooks": [ { "type": "command", "command": "node /full/path/to/permission-wait.js" } ] }
    ]
  }
}
```
