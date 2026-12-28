import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';

export function useLiveQuery<T>(querier: () => Promise<T>, initialValue: T): T {
  const [data, setData] = useState<T>(initialValue);

  useEffect(() => {
    const subscription = liveQuery(querier).subscribe({
      next: (val) => setData(val),
      error: (err) => console.error('Dexie liveQuery error:', err),
    });
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return data;
}
