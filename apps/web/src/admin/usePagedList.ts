import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api-client';

type Paged<T> = { items: T[]; nextCursor: string | null };

/**
 * Cursor-paged list state for admin tables. A new `fetchPage` (its inputs changed) restarts from the first page;
 * responses from superseded requests are ignored, and `more` is a no-op while a request is in flight.
 */
export function usePagedList<T, P extends Paged<T> = Paged<T>>(fetchPage: (cursor?: string) => Promise<P>, fallback: string) {
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState<P | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const version = useRef(0);
  const busy = useRef(false);
  const run = useCallback(async (after?: string) => {
    if (after && busy.current) return;
    const current = ++version.current;
    busy.current = true; setLoading(true);
    if (!after) setCursor(null);
    try {
      const result = await fetchPage(after);
      if (current !== version.current) return;
      setItems(existing => after ? [...existing, ...result.items] : result.items);
      setPage(result); setCursor(result.nextCursor ?? null); setError('');
    } catch (failure) {
      if (current !== version.current) return;
      setError(errorMessage(failure, fallback));
      if (!after) setItems([]);
    } finally {
      if (current === version.current) { busy.current = false; setLoading(false); }
    }
  }, [fetchPage, fallback]);
  useEffect(() => { void run(); }, [run]);
  return { items, page, cursor, loading, error, setError, reload: useCallback(() => run(), [run]), more: useCallback(() => { if (cursor) void run(cursor); }, [cursor, run]) };
}
