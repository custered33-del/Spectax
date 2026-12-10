/**
 * Videos you pulled in through live search and channel pages, kept on this
 * device so they stay in your feed after a reload (newest first, capped).
 */
import { videoKey } from './platforms.js';
import { compactRow, expandRow } from './catalogRows.js';

const KEY = 'spectax:imported';
const MAX = 2500;

export function loadImported() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.map(expandRow) : [];
  } catch {
    return [];
  }
}

/** Adds rows (newest import first); returns nothing, never throws. */
export function saveImported(rows) {
  if (!rows.length) return;
  try {
    const byKey = new Map();
    for (const r of [...rows, ...loadImported()]) {
      const k = videoKey(r);
      if (!byKey.has(k)) byKey.set(k, r);
    }
    const strip = ({ id, comment_count, added_by, ...r }) => compactRow(r); // eslint-disable-line no-unused-vars
    localStorage.setItem(KEY, JSON.stringify([...byKey.values()].slice(0, MAX).map(strip)));
  } catch {
    /* storage full / private mode: they still stay for this visit */
  }
}
