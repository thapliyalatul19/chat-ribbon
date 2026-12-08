// Feature 5 (pure part): the "answer delivered" signal of the decision file, and which questions are new.
// The file is the only channel: the panel writes "answered", whoever consumes the answer writes a "read" line
// {"id":..., "state":"read", "by":..., "at":...}. No message system, no network, no other file.
'use strict';

const DEFAULT_TIMEOUT_MIN = 5;

// What to show under an answered question. null for a question that is still open.
//   { savedAt, readBy, readAt, late }   late = no read line after timeoutMin minutes -> "not read yet" in the warning colour
// An "acted" record counts as read (the answer was carried out), shown with the acting time.
function deliveryOf(rec, now, timeoutMin) {
  if (!rec || rec.state === 'open') return null;
  const savedAt = rec.answered_at || null;
  const readAt = rec.read_at || (rec.state === 'acted' ? rec.acted_at || null : null);
  const readBy = rec.read_by || (rec.read_at ? '' : null);
  const isRead = !!(rec.read_at || rec.state === 'acted');
  const t = Date.parse(savedAt || '');
  const limit = (Number(timeoutMin) > 0 ? Number(timeoutMin) : DEFAULT_TIMEOUT_MIN) * 60000;
  const late = !isRead && !Number.isNaN(t) && now - t > limit;
  return { savedAt, readBy: isRead ? (readBy || '') : null, readAt: isRead ? readAt : null, read: isRead, late };
}

// Ids in `openList` that were not in `prevIds` (a Set). prevIds === null = first look: nothing counts as new.
function newOpenIds(prevIds, openList) {
  if (prevIds === null || prevIds === undefined) return [];
  return openList.filter(d => !prevIds.has(d.id)).map(d => d.id);
}

module.exports = { deliveryOf, newOpenIds, DEFAULT_TIMEOUT_MIN };
