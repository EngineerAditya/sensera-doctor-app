/**
 * lib/useQuery.ts
 *
 * A tiny stale-while-revalidate layer over lib/offlineCache.ts — the single
 * data-fetching shape every screen uses. Deliberately NOT @tanstack/react-query:
 * the app has no mutation graph to invalidate, so a ~150-line owned hook keeps
 * the bundle lean and OTA-hot-fixable. The return signature mirrors react-query
 * ({data,error,loading,refetch}) so a later migration would be low-churn.
 *
 * Behaviour:
 *   - Hydrates from the per-user cache first (instant, offline), then revalidates
 *     in the background and writes the fresh result back to cache.
 *   - On a failed revalidate it KEEPS the cached data (offline-friendly) and
 *     exposes `error` so the screen can show a quiet retry.
 *   - `setData`/`setItems` let a screen apply an optimistic mutation (and persist
 *     it) without a full refetch — this is the "merge by key" path.
 *
 * Re-fetch is keyed on `cacheKey` (+ refetch()), NOT on the fetcher's identity:
 * callers pass a fresh closure each render, so any parameter the fetcher closes
 * over (e.g. an ownerId) MUST be encoded into `cacheKey` to trigger a reload.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { getCache, setCache } from './offlineCache';
import { buildPage, type Cursor, type Page } from './pagination';

function useIsMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

export type QueryResult<T> = {
  data: T | null;
  error: unknown;
  loading: boolean; // true until the first value (cache or network) arrives
  refetching: boolean; // background revalidate while data is already shown
  refetch: () => void;
  /** Optimistic local update; also written to cache when caching is enabled. */
  setData: (updater: T | ((prev: T | null) => T)) => void;
};

export type QueryOptions<T> = {
  /** Caching is enabled only when BOTH are provided. null/undefined → no cache. */
  cacheUserId?: string | null;
  cacheKey?: string | null;
  fetcher: () => Promise<T>;
  enabled?: boolean;
};

export function useQuery<T>(opts: QueryOptions<T>): QueryResult<T> {
  const { cacheUserId, cacheKey, fetcher, enabled = true } = opts;
  const canCache = !!(cacheUserId && cacheKey);
  const [data, setDataState] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refetching, setRefetching] = useState(false);
  const [tick, setTick] = useState(0);
  const mounted = useIsMounted();

  useEffect(() => {
    let active = true;
    if (!enabled) {
      setLoading(false);
      return;
    }
    setRefetching(true);

    (async () => {
      if (canCache) {
        const cached = await getCache<T>(cacheUserId!, cacheKey!);
        if (active && mounted.current && cached != null) {
          setDataState(cached);
          setLoading(false); // route/render on cache immediately
        }
      }
      try {
        const fresh = await fetcher();
        if (!active || !mounted.current) return;
        setDataState(fresh);
        setError(null);
        if (canCache) void setCache(cacheUserId!, cacheKey!, fresh);
      } catch (err) {
        if (!active || !mounted.current) return;
        setError(err); // keep cached data
      } finally {
        if (active && mounted.current) {
          setLoading(false);
          setRefetching(false);
        }
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheUserId, cacheKey, enabled, tick]);

  const refetch = useCallback(() => setTick((t) => t + 1), []);

  const setData = useCallback(
    (updater: T | ((prev: T | null) => T)) => {
      setDataState((prev) => {
        const next = typeof updater === 'function' ? (updater as (p: T | null) => T)(prev) : updater;
        if (canCache && next != null) void setCache(cacheUserId!, cacheKey!, next);
        return next;
      });
    },
    [canCache, cacheUserId, cacheKey],
  );

  return { data, error, loading, refetching, refetch, setData };
}

// ─── Keyset-paginated variant ────────────────────────────────────────────────

export type PagedResult<T> = {
  items: T[];
  error: unknown;
  loading: boolean; // first page, no data yet
  refreshing: boolean; // pull-to-refresh in flight
  loadingMore: boolean; // next-page fetch in flight
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => void;
  /** Optimistic local update of the list (e.g. prepend an upload); persists page 1. */
  setItems: (updater: T[] | ((prev: T[]) => T[])) => void;
};

export type PagedOptions<T> = {
  cacheUserId?: string | null;
  cacheKey?: string | null; // caches the FIRST page only (offline first-paint)
  fetchPage: (cursor: Cursor | null) => Promise<Page<T>>;
  enabled?: boolean;
};

export function usePagedQuery<T>(opts: PagedOptions<T>): PagedResult<T> {
  const { cacheUserId, cacheKey, fetchPage, enabled = true } = opts;
  const canCache = !!(cacheUserId && cacheKey);
  const [items, setItemsState] = useState<T[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [tick, setTick] = useState(0);
  const cursorRef = useRef<Cursor | null>(null);
  const loadingMoreRef = useRef(false);
  const mounted = useIsMounted();

  // First page: hydrate from cache, then revalidate.
  useEffect(() => {
    let active = true;
    if (!enabled) {
      setLoading(false);
      return;
    }
    (async () => {
      if (canCache) {
        const cached = await getCache<T[]>(cacheUserId!, cacheKey!);
        if (active && mounted.current && cached?.length) {
          setItemsState(cached);
          setLoading(false);
        }
      }
      try {
        const page = await fetchPage(null);
        if (!active || !mounted.current) return;
        setItemsState(page.items);
        cursorRef.current = page.nextCursor;
        setHasMore(page.hasMore);
        setError(null);
        if (canCache) void setCache(cacheUserId!, cacheKey!, page.items);
      } catch (err) {
        if (!active || !mounted.current) return;
        setError(err);
      } finally {
        if (active && mounted.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheUserId, cacheKey, enabled, tick]);

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current || !hasMore || !cursorRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    fetchPage(cursorRef.current)
      .then((page) => {
        if (!mounted.current) return;
        setItemsState((prev) => [...prev, ...page.items]);
        cursorRef.current = page.nextCursor;
        setHasMore(page.hasMore);
      })
      .catch((err) => {
        if (mounted.current) setError(err);
      })
      .finally(() => {
        loadingMoreRef.current = false;
        if (mounted.current) setLoadingMore(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, fetchPage]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    cursorRef.current = null;
    setTick((t) => t + 1);
  }, []);

  const setItems = useCallback(
    (updater: T[] | ((prev: T[]) => T[])) => {
      setItemsState((prev) => {
        const next = typeof updater === 'function' ? (updater as (p: T[]) => T[])(prev) : updater;
        if (canCache) void setCache(cacheUserId!, cacheKey!, next);
        return next;
      });
    },
    [canCache, cacheUserId, cacheKey],
  );

  return { items, error, loading, refreshing, loadingMore, hasMore, loadMore, refresh, setItems };
}

// Re-export so screens import pagination helpers from one place.
export { buildPage, type Cursor, type Page };
