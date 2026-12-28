import { useEffect, useState, type DependencyList } from 'react';
import { liveQuery } from 'dexie';

/**
 * Subscribes to a Dexie liveQuery with optional dependency tracking.
 */
export function useLiveQuery<T>(
  querier: () => Promise<T>,
  initialValue: T,
  deps: DependencyList = []
): T {
  const [data, setData] = useState<T>(initialValue);

  useEffect(() => {
    let active = true;
    const subscription = liveQuery(querier).subscribe({
      next: (val) => {
        if (active) setData(val);
      },
      error: (err) => console.error('Dexie liveQuery error:', err),
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return data;
}
