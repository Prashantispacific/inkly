import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { db, getOrCreateReaderState, updateReaderState, type LibraryItem } from '../db/schema';
import { createObjectUrlForUri } from '../services/storageService';
import { createId, formatSeconds } from '../utils/formatters';

interface AudioPlayerContextValue {
  activeItem: LibraryItem | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  playItem: (item: LibraryItem, startAtSec?: number) => Promise<void>;
  togglePlay: () => void;
  seekTo: (seconds: number) => void;
  skipBy: (deltaSeconds: number) => void;
  setRate: (rate: number) => void;
  stopAndClose: () => void;
  dropTimestampNote: (customText?: string) => Promise<number | null>;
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
      const item = activeItemRef.current;
      if (item && dur > 0 && (!item.totalUnits || Math.abs(item.totalUnits - dur) > 1)) {
        db.items.update(item.id, { totalUnits: Math.round(dur) }).catch(() => undefined);
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => {
      setIsPlaying(false);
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
  }, []);

  // Periodically save progress every 5 seconds while playing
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
    }, 5000);
    return () => clearInterval(interval);
  }, [isPlaying]);

  const playItem = useCallback(async (item: LibraryItem, startAtSec?: number) => {
    const audio = audioRef.current;
    if (!audio) return;

    const state = await getOrCreateReaderState(item.id);
    setPlaybackRate(state.playbackRate || 1.0);

    if (activeItemRef.current?.id !== item.id) {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      const url = await createObjectUrlForUri(item.fileUriOrUrl);
      if (!url) return;
      objectUrlRef.current = url;
      audio.src = url;
      setActiveItem(item);
      await db.items.update(item.id, { lastOpenedAt: Date.now() });
    }

    audio.playbackRate = state.playbackRate || 1.0;
    const resumeTime = startAtSec ?? item.lastUnit ?? 0;

    const applySeekAndPlay = () => {
      if (resumeTime > 0 && Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(resumeTime, Math.max(0, audio.duration - 0.5));
      } else if (resumeTime > 0) {
        audio.currentTime = resumeTime;
      }
      audio.play().catch(() => undefined);
    };

    if (audio.readyState >= 1) {
      applySeekAndPlay();
    } else {
      const onReady = () => {
        audio.removeEventListener('loadedmetadata', onReady);
        applySeekAndPlay();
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
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, []);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(seconds, audio.duration || seconds));
    setCurrentTime(audio.currentTime);
  }, []);

  const skipBy = useCallback((delta: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min((audio.currentTime || 0) + delta, audio.duration || Infinity));
    setCurrentTime(audio.currentTime);
  }, []);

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
    setActiveItem(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, []);

  const dropTimestampNote = useCallback(async (customText?: string): Promise<number | null> => {
    const item = activeItemRef.current;
    const audio = audioRef.current;
    if (!item || !audio) return null;

    const anchoredSec = Math.max(0, Math.floor((audio.currentTime || 0) - 15));
    const now = Date.now();
    await db.notes.put({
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
    });
    return anchoredSec;
  }, []);

  return (
    <AudioPlayerContext.Provider
      value={{
        activeItem,
        isPlaying,
        currentTime,
        duration,
        playbackRate,
        playItem,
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
