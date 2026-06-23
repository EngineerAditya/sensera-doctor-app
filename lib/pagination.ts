/**
 * lib/pagination.ts
 *
 * Keyset (cursor) pagination primitives shared by every list-backed screen.
 *
 * We page on `(created_at desc, id desc)` — NEVER OFFSET — so inserts/deletes
 * during scrolling can't drop or duplicate rows. The `id` tiebreak is mandatory:
 * two rows can share a `created_at`, and without the tiebreak the boundary row
 * would be skipped or repeated across pages.
 */

/** Opaque cursor: the last-seen row's created_at (ISO) + id tiebreak. */
export type Cursor = { ts: string; id: string };

export type Page<T> = {
  items: T[];
  nextCursor: Cursor | null;
  hasMore: boolean;
};

/**
 * PostgREST `.or()` predicate selecting rows strictly AFTER `cursor` under a
 * `(created_at desc, id desc)` ordering:
 *   created_at < ts  OR  (created_at = ts AND id < id)
 */
export function keysetBeforeFilter(cursor: Cursor): string {
  return `created_at.lt.${cursor.ts},and(created_at.eq.${cursor.ts},id.lt.${cursor.id})`;
}

/**
 * Turn `limit + 1` rows fetched in `(created_at desc, id desc)` order into a
 * Page: fetching one extra row tells us whether there's a next page without a
 * separate count query. `toCursor` reads the keyset fields off the last kept
 * item (which must carry id + createdAt).
 */
export function buildPage<T>(rows: T[], limit: number, toCursor: (row: T) => Cursor): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? toCursor(last) : null,
    hasMore,
  };
}
