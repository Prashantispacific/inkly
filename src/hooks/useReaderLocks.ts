import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

export function useReaderLocks(opts: {
  keepAwake: boolean;
  lockOrientation: 'none' | 'portrait' | 'landscape';
}) {
  const [wakeActive, setWakeActive] = useState(false);

  // Screen Wake Lock (Browser Wake Lock API)
  useEffect(() => {
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (!opts.keepAwake) {
        setWakeActive(false);
        return;
      }
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
        };
        if (nav.wakeLock?.request) {
          sentinel = await nav.wakeLock.request('screen');
          if (!cancelled) setWakeActive(true);
        }
      } catch {
        if (!cancelled) setWakeActive(false);
      }
    };

    acquire();

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && opts.keepAwake) {
        acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      sentinel?.release().catch(() => undefined);
      setWakeActive(false);
    };
  }, [opts.keepAwake]);

  // Orientation Lock (Capacitor ScreenOrientation or Web Screen Orientation API)
  useEffect(() => {
    const win = window as unknown as {
      Capacitor?: {
        Plugins?: {
          ScreenOrientation?: {
            lock: (o: { orientation: string }) => Promise<void>;
            unlock: () => Promise<void>;
          };
        };
      };
    };

    const nativeOrientation = Capacitor.isNativePlatform()
      ? win.Capacitor?.Plugins?.ScreenOrientation
      : undefined;

    if (opts.lockOrientation === 'none') {
      if (nativeOrientation) {
        nativeOrientation.unlock().catch(() => undefined);
      } else {
        try {
          (screen.orientation as unknown as { unlock?: () => void })?.unlock?.();
        } catch {
          // Ignore unsupported browser orientation unlock
        }
      }
      return;
    }

    if (nativeOrientation) {
      nativeOrientation.lock({ orientation: opts.lockOrientation }).catch(() => undefined);
    } else {
      try {
        const lockFn = (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock;
        if (lockFn) {
          lockFn.call(screen.orientation, opts.lockOrientation).catch(() => undefined);
        }
      } catch {
        // Browsers often restrict screen.orientation.lock outside fullscreen PWA
      }
    }
  }, [opts.lockOrientation]);

  return { wakeActive };
}
