import { useEffect, useState } from 'react';

export type SearchLoader<T> = (
  query: string,
  cursor: string | null,
  signal: AbortSignal,
) => Promise<{ items: T[]; next_cursor?: string | null }>;

export function useSearchPage<T>(load: SearchLoader<T>, revision = 0) {
  const [query, setQuery] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1) ?? null;
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    void load(query, cursor, request.signal)
      .then((result) => {
        if (request.signal.aborted) return;
        setItems(result.items);
        setNext(result.next_cursor ?? null);
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [load, query, cursor, retry, revision]);

  return {
    query,
    items,
    next,
    loading,
    error,
    search(value: string) {
      const term = value.trim();
      if (term === query && !cursor) return;
      setLoading(true);
      setError(false);
      setNext(null);
      setItems([]);
      setCursors([]);
      setQuery(term);
    },
    more() {
      if (!next) return;
      setLoading(true);
      setError(false);
      setCursors((current) => [...current, next]);
    },
    previous() {
      if (!cursor) return;
      setLoading(true);
      setError(false);
      setCursors((current) => current.slice(0, -1));
    },
    first() {
      setLoading(true);
      setError(false);
      setCursors([]);
    },
    hasPrevious: cursor !== null,
    reload() {
      setLoading(true);
      setError(false);
      setNext(null);
      setItems([]);
      setCursors([]);
      setRetry((value) => value + 1);
    },
  };
}
