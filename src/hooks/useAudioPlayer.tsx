import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { db, getOrCreateReaderState, updateReaderState, type LibraryItem, type Note } from '../db/schema';
import { createObjectUrlForUri } from '../services/storageService';
import { createId, formatSeconds } from '../utils/formatters';

interface PlayOptions {
  startAtSec?: number;
  autoplay?: boolean;
}

interface AudioPlayerContextValue {
  activeItem: LibraryItem | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  playItem: (item: LibraryItem, startAtSec?: number) => Promise<void>;
  openItemInPlayer: (item: LibraryItem, startAtSec?: number) => Promise<void>;
  togglePlay: () => void;
  seekTo: (seconds: number) => void;
  skipBy: (deltaSeconds: number) => void;
  setRate: (rate: number) => void;
  stopAndClose: () => void;
  dropTimestampNote: (customText?: string, overrideTimeSec?: number) => Promise<Note | null>;
}

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

export function AudioPlayerProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [activeItem, setActiveItem] = useState<LibraryItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);

  const activeItemRef = useRef<LibraryItem | null>(null);
  activeItemRef.current = activeItem;
  const userInteractedWhileLoadingRef = useRef(false);
  const loadingItemIdRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);

  const updateMediaSessionPos = useCallback((audio: HTMLAudioElement) => {
    try {
      if ('mediaSession' in navigator && navigator.mediaSession.setPositionState) {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          navigator.mediaSession.setPositionState({
            duration: audio.duration,
            playbackRate: audio.playbackRate || 1,
            position: Math.min(audio.duration, Math.max(0, audio.currentTime)),
          });
        }
      }
    } catch {
      // Ignore browsers where setPositionState throws on non-ready streams
    }
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };
    const onLoadedMetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      setDuration(dur);
      updateMediaSessionPos(audio);
      const item = activeItemRef.current;
      if (item && dur > 0 && (!item.totalUnits || Math.abs(item.totalUnits - dur) > 1)) {
        db.items.update(item.id, { totalUnits: Math.round(dur) }).catch(() => undefined);
      }
    };
    const onPlay = () => {
      setIsPlaying(true);
      updateMediaSessionPos(audio);
    };
    const onPause = () => {
      setIsPlaying(false);
      updateMediaSessionPos(audio);
      const item = activeItemRef.current;
      if (item) {
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : item.totalUnits || 1;
        db.items
          .update(item.id, {
            lastUnit: Math.floor(audio.currentTime),
            progress: Math.min(1, audio.currentTime / dur),
            lastOpenedAt: Date.now(),
          })
          .catch(() => undefined);
      }
    };
    const onEnded = () => {
      setIsPlaying(false);
      const item = activeItemRef.current;
      if (item) {
        db.items.update(item.id, { progress: 1, lastUnit: 0 }).catch(() => undefined);
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, [updateMediaSessionPos]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      const audio = audioRef.current;
      const item = activeItemRef.current;
      if (!audio || !item) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : item.totalUnits || 1;
      db.items
        .update(item.id, {
          lastUnit: Math.floor(audio.currentTime),
          progress: Math.min(1, audio.currentTime / dur),
        })
        .catch(() => undefined);
      updateMediaSessionPos(audio);
    }, 5000);
    return () => clearInterval(interval);
  }, [isPlaying, updateMediaSessionPos]);

  const loadItemInternal = useCallback(
    async (item: LibraryItem, opts: PlayOptions = {}) => {
      const audio = audioRef.current;
      if (!audio) return;

      const isAlreadyLoaded = activeItemRef.current?.id === item.id;
      if (isAlreadyLoaded) {
        const state = await getOrCreateReaderState(item.id);
        const targetRate = state.playbackRate || 1.0;
        setPlaybackRate(targetRate);
        audio.playbackRate = targetRate;
        setActiveItem(item);
        if (opts.startAtSec !== undefined) {
          userInteractedWhileLoadingRef.current = true;
          const target = Math.max(0, opts.startAtSec);
          audio.currentTime = Number.isFinite(audio.duration)
            ? Math.min(target, Math.max(0, audio.duration - 0.3))
            : target;
          setCurrentTime(audio.currentTime);
        }
        if (opts.autoplay) {
          audio.play().catch(() => undefined);
        }
        return;
      }

      if (loadingItemIdRef.current === item.id && opts.startAtSec === undefined) {
        return;
      }

      const token = ++loadTokenRef.current;
      loadingItemIdRef.current = item.id;
      userInteractedWhileLoadingRef.current = false;
      const resumeTime = opts.startAtSec ?? item.lastUnit ?? 0;
      setDuration(item.totalUnits || 0);
      setCurrentTime(resumeTime);

      const state = await getOrCreateReaderState(item.id);
      if (token !== loadTokenRef.current) return;
      const targetRate = state.playbackRate || 1.0;
      setPlaybackRate(targetRate);
      audio.playbackRate = targetRate;

      const url = await createObjectUrlForUri(item.fileUriOrUrl);
      if (!url) {
        if (token === loadTokenRef.current) loadingItemIdRef.current = null;
        return;
      }
      if (token !== loadTokenRef.current) {
        URL.revokeObjectURL(url);
        return;
      }

      const prevUrl = objectUrlRef.current;
      objectUrlRef.current = url;
      audio.pause();
      audio.src = url;
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
      loadingItemIdRef.current = null;
      setActiveItem(item);
      await db.items.update(item.id, { lastOpenedAt: Date.now() });

      const applySeekAndOptionalPlay = () => {
        if (!userInteractedWhileLoadingRef.current) {
          if (resumeTime > 0 && Number.isFinite(audio.duration)) {
            audio.currentTime = Math.min(resumeTime, Math.max(0, audio.duration - 0.5));
          } else if (resumeTime > 0) {
            audio.currentTime = resumeTime;
          }
          setCurrentTime(audio.currentTime);
        }
        if (opts.autoplay !== false) {
          audio.play().catch(() => undefined);
        }
      };

      if (audio.readyState >= 1) {
        applySeekAndOptionalPlay();
      } else {
        const onReady = () => {
          audio.removeEventListener('loadedmetadata', onReady);
          applySeekAndOptionalPlay();
        };
        audio.addEventListener('loadedmetadata', onReady);
      }

      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title,
          artist: item.author || 'Inkly Audio',
        });
        navigator.mediaSession.setActionHandler('play', () => audio.play().catch(() => undefined));
        navigator.mediaSession.setActionHandler('pause', () => audio.pause());
        navigator.mediaSession.setActionHandler('seekbackward', () => {
          audio.currentTime = Math.max(0, audio.currentTime - 15);
        });
        navigator.mediaSession.setActionHandler('seekforward', () => {
          audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 15);
        });
      }
    },
    []
  );

  const playItem = useCallback(
    async (item: LibraryItem, startAtSec?: number) => {
      await loadItemInternal(item, { startAtSec, autoplay: true });
    },
    [loadItemInternal]
  );

  const openItemInPlayer = useCallback(
    async (item: LibraryItem, startAtSec?: number) => {
      const isAlreadySame = activeItemRef.current?.id === item.id;
      await loadItemInternal(item, {
        startAtSec,
        autoplay: isAlreadySame ? startAtSec !== undefined : true,
      });
    },
    [loadItemInternal]
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, []);

  const seekTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      userInteractedWhileLoadingRef.current = true;
      const limit = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : seconds;
      audio.currentTime = Math.max(0, Math.min(seconds, limit));
      setCurrentTime(audio.currentTime);
      updateMediaSessionPos(audio);
    },
    [updateMediaSessionPos]
  );

  const skipBy = useCallback(
    (delta: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      userInteractedWhileLoadingRef.current = true;
      const limit = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
      audio.currentTime = Math.max(0, Math.min((audio.currentTime || 0) + delta, limit));
      setCurrentTime(audio.currentTime);
      updateMediaSessionPos(audio);
    },
    [updateMediaSessionPos]
  );

  const setRate = useCallback((rate: number) => {
    const audio = audioRef.current;
    setPlaybackRate(rate);
    if (audio) audio.playbackRate = rate;
    const item = activeItemRef.current;
    if (item) {
      updateReaderState(item.id, { playbackRate: rate }).catch(() => undefined);
    }
  }, []);

  const stopAndClose = useCallback(() => {
    loadTokenRef.current++;
    loadingItemIdRef.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
      navigator.mediaSession.setActionHandler('seekbackward', null);
      navigator.mediaSession.setActionHandler('seekforward', null);
    }
    setActiveItem(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, []);

  const dropTimestampNote = useCallback(
    async (customText?: string, overrideTimeSec?: number): Promise<Note | null> => {
      const item = activeItemRef.current;
      const audio = audioRef.current;
      if (!item || !audio) return null;

      const baseTime = overrideTimeSec ?? audio.currentTime ?? 0;
      const anchoredSec = Math.max(0, Math.floor(baseTime - 15));
      const now = Date.now();
      const note: Note = {
        id: createId('note'),
        itemId: item.id,
        kind: 'note',
        anchorType: 'timestamp',
        anchorValue: anchoredSec,
        anchorMeta: { startTime: anchoredSec },
        contextLabel: formatSeconds(anchoredSec),
        content: customText?.trim() || `Timestamp note captured at ${formatSeconds(anchoredSec)} (-15s).`,
        createdAt: now,
        updatedAt: now,
      };
      await db.notes.put(note);
      return note;
    },
    []
  );

  return (
    <AudioPlayerContext.Provider
      value={{
        activeItem,
        isPlaying,
        currentTime,
        duration,
        playbackRate,
        playItem,
        openItemInPlayer,
        togglePlay,
        seekTo,
        skipBy,
        setRate,
        stopAndClose,
        dropTimestampNote,
      }}
    >
      {children}
    </AudioPlayerContext.Provider>
  );
}

export function useAudioPlayer(): AudioPlayerContextValue {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) {
    throw new Error('useAudioPlayer must be used within AudioPlayerProvider');
  }
  return ctx;
}
