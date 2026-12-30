import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
} from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

interface BackHandlerEntry {
  id: string;
  priority: number;
  seq: number;
  onBack: () => void;
}

interface BackHandlerContextValue {
  register: (id: string, priority: number, onBack: () => void) => void;
  unregister: (id: string) => void;
  triggerBack: (minPriority?: number) => boolean;
}

const BackHandlerContext = createContext<BackHandlerContextValue | null>(null);

export function BackHandlerProvider({
  children,
  onRootBack,
}: {
  children: React.ReactNode;
  onRootBack?: () => void;
}) {
  const entriesRef = useRef<Map<string, BackHandlerEntry>>(new Map());
  const seqRef = useRef(0);
  const onRootBackRef = useRef(onRootBack);
  onRootBackRef.current = onRootBack;

  const register = useCallback((id: string, priority: number, onBack: () => void) => {
    const existing = entriesRef.current.get(id);
    entriesRef.current.set(id, {
      id,
      priority,
      seq: existing ? existing.seq : ++seqRef.current,
      onBack,
    });
  }, []);

  const unregister = useCallback((id: string) => {
    entriesRef.current.delete(id);
  }, []);

  const triggerBack = useCallback((minPriority = 0): boolean => {
    const list = Array.from(entriesRef.current.values()).filter(
      (entry) => entry.priority >= minPriority
    );
    if (list.length === 0) return false;
    list.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.seq - a.seq;
    });
    list[0].onBack();
    return true;
  }, []);

  // Android Capacitor hardware/gesture back button listener
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    CapApp.addListener('backButton', () => {
      const handled = triggerBack(0);
      if (!handled) {
        onRootBackRef.current?.();
      }
    })
      .then((h) => {
        if (disposed) {
          h.remove().catch(() => undefined);
        } else {
          handle = h;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      handle?.remove().catch(() => undefined);
    };
  }, [triggerBack]);

  // Global Escape key closes active modals/drawers/transient modes (priority >= 200)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const handled = triggerBack(200);
      if (handled) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerBack]);

  return (
    <BackHandlerContext.Provider value={{ register, unregister, triggerBack }}>
      {children}
    </BackHandlerContext.Provider>
  );
}

/**
 * Registers a dismissible UI layer (modal, drawer, active mode, route, filter)
 * onto Inkly's LIFO BackHandler stack. Higher priority unwinds first.
 */
export function useBackHandler(
  active: boolean,
  onBack: () => void,
  priority = 200
): void {
  const ctx = useContext(BackHandlerContext);
  const id = useId();
  const callbackRef = useRef(onBack);
  callbackRef.current = onBack;

  useEffect(() => {
    if (!ctx || !active) return;
    ctx.register(id, priority, () => callbackRef.current());
    return () => ctx.unregister(id);
  }, [ctx, active, priority, id]);
}

export function useBackDispatcher() {
  const ctx = useContext(BackHandlerContext);
  return ctx?.triggerBack ?? (() => false);
}
