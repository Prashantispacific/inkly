import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  Download,
  Headphones,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  db,
  getOrCreateReaderState,
  updateReaderState,
  type LibraryItem,
  type Note,
} from '../../db/schema';
import { renderNoteMarkdown } from '../../engines/docEngine';
import {
  buildYouTubeEmbedUrl,
  parseYouTubeId,
  sendYouTubeCommand,
  sendYouTubeListeningHandshake,
} from '../../engines/youtube';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { useBackHandler } from '../../hooks/useBackHandler';
import { createObjectUrlForUri } from '../../services/storageService';
import { exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { createId, formatSeconds } from '../../utils/formatters';

interface MediaPlayerViewProps {
  item: LibraryItem;
  notes: Note[];
  initialSeekSeconds?: number;
  onDeleteNote?: (note: Note) => Promise<void> | void;
  onBack: () => void;
}

const SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0, 2.5];

export function MediaPlayerView({
  item,
  notes,
  initialSeekSeconds,
  onDeleteNote,
  onBack,
}: MediaPlayerViewProps) {
  const audioPlayer = useAudioPlayer();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytFrameRef = useRef<HTMLIFrameElement | null>(null);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [currentSec, setCurrentSec] = useState<number>(initialSeekSeconds ?? item.lastUnit ?? 0);
  const [durationSec, setDurationSec] = useState<number>(item.totalUnits ?? 0);
  const [rate, setRate] = useState<number>(1.0);
  const [noteDraft, setNoteDraft] = useState('');
  const [capturedSec, setCapturedSec] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  useBackHandler(Boolean(editingId), () => setEditingId(null), 300);
  const [ytOffline, setYtOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const currentSecRef = useRef(currentSec);
  const durationSecRef = useRef(durationSec);
  currentSecRef.current = currentSec;
  durationSecRef.current = durationSec;

  const ytId = item.type === 'yt' ? parseYouTubeId(item.fileUriOrUrl) : null;

  // Keep YouTube embed URL stable per item so seeking never reloads the iframe
  const initialYtEmbedUrl = useMemo(() => {
    if (!ytId) return '';
    return buildYouTubeEmbedUrl(ytId, initialSeekSeconds ?? item.lastUnit ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, ytId]);

  useEffect(() => {
    getOrCreateReaderState(item.id).then((st) => {
      setRate(st.playbackRate || 1.0);
    });
  }, [item.id]);

  // Hand off audio items to persistent AudioPlayerProvider without resetting ongoing playback
  useEffect(() => {
    if (item.type === 'audio') {
      audioPlayer.openItemInPlayer(item, initialSeekSeconds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, initialSeekSeconds]);

  // Seek YouTube via postMessage if initialSeekSeconds changes for the same open YT item
  useEffect(() => {
    if (item.type === 'yt' && initialSeekSeconds !== undefined) {
      sendYouTubeCommand(ytFrameRef.current, 'seekTo', [initialSeekSeconds, true]);
      setCurrentSec(initialSeekSeconds);
    }
  }, [item.type, initialSeekSeconds]);

  // Track online status for YouTube embed resilience
  useEffect(() => {
    const onOnline = () => setYtOffline(false);
    const onOffline = () => setYtOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Resolve local video Blob URL
  useEffect(() => {
    if (item.type !== 'video') return;
    let revoked = false;
    let activeUrl: string | null = null;
    createObjectUrlForUri(item.fileUriOrUrl).then((url) => {
      if (revoked) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      activeUrl = url;
      setVideoUrl(url);
    });
    return () => {
      revoked = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [item.id, item.fileUriOrUrl, item.type]);

  // YouTube postMessage time tracking bridge
  useEffect(() => {
    if (item.type !== 'yt' || !ytId) return;

    const handleMsg = (event: MessageEvent) => {
      if (!event.origin.includes('youtube')) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'infoDelivery' && data.info) {
          if (typeof data.info.currentTime === 'number') {
            setCurrentSec(data.info.currentTime);
          }
          if (typeof data.info.duration === 'number' && data.info.duration > 0) {
            setDurationSec(data.info.duration);
          }
        }
      } catch {
        // Ignore unrelated postMessages
      }
    };

    window.addEventListener('message', handleMsg);
    const pollTimer = setInterval(() => {
      sendYouTubeListeningHandshake(ytFrameRef.current);
    }, 1000);

    return () => {
      window.removeEventListener('message', handleMsg);
      clearInterval(pollTimer);
    };
  }, [item.type, ytId]);

  // Periodic & unmount persistence for Video and YouTube progress
  useEffect(() => {
    if (item.type !== 'yt' && item.type !== 'video') return;
    const persistProgress = () => {
      const sec = Math.floor(currentSecRef.current);
      const dur = durationSecRef.current;
      if (sec <= 0 && dur <= 0) return;
      db.items
        .update(item.id, {
          lastUnit: sec,
          totalUnits: dur > 0 ? Math.round(dur) : item.totalUnits,
          progress: dur > 0 ? Math.min(1, sec / dur) : item.progress,
        })
        .catch(() => undefined);
    };

    const timer = setInterval(persistProgress, 5000);
    return () => {
      clearInterval(timer);
      persistProgress();
    };
  }, [item.id, item.type, item.totalUnits, item.progress]);

  const liveTime = item.type === 'audio' ? audioPlayer.currentTime : currentSec;
  const liveDuration =
    item.type === 'audio'
      ? audioPlayer.duration || item.totalUnits || 0
      : durationSec;

  const seekToSecond = (sec: number) => {
    const target = Math.max(0, Math.floor(sec));
    if (item.type === 'audio') {
      audioPlayer.seekTo(target);
    } else if (item.type === 'video' && videoRef.current) {
      videoRef.current.currentTime = target;
      setCurrentSec(target);
      videoRef.current.play().catch(() => undefined);
    } else if (item.type === 'yt') {
      sendYouTubeCommand(ytFrameRef.current, 'seekTo', [target, true]);
      sendYouTubeCommand(ytFrameRef.current, 'playVideo', []);
      setCurrentSec(target);
    }
  };

  const skipBy = (delta: number) => {
    if (item.type === 'audio') {
      audioPlayer.skipBy(delta);
    } else {
      const next = Math.max(
        0,
        Math.min(liveDuration > 0 ? liveDuration : Infinity, liveTime + delta)
      );
      seekToSecond(next);
    }
  };

  const applyRate = (nextRate: number) => {
    setRate(nextRate);
    updateReaderState(item.id, { playbackRate: nextRate }).catch(() => undefined);
    if (item.type === 'audio') {
      audioPlayer.setRate(nextRate);
    } else if (item.type === 'video' && videoRef.current) {
      videoRef.current.playbackRate = nextRate;
    } else if (item.type === 'yt') {
      sendYouTubeCommand(ytFrameRef.current, 'setPlaybackRate', [nextRate]);
    }
  };

  const freezeAnchorAtCurrentMinus15 = () => {
    const anchor = Math.max(0, Math.floor(liveTime - 15));
    setCapturedSec(anchor);
    return anchor;
  };

  const handleSaveTimestampNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const anchor = capturedSec ?? Math.max(0, Math.floor(liveTime - 15));
    const now = Date.now();
    await db.notes.put({
      id: createId('note'),
      itemId: item.id,
      kind: 'note',
      anchorType: 'timestamp',
      anchorValue: anchor,
      anchorMeta: { startTime: anchor },
      contextLabel: formatSeconds(anchor),
      content: noteDraft.trim() || `Key moment at ${formatSeconds(anchor)}`,
      createdAt: now,
      updatedAt: now,
    });
    setNoteDraft('');
    setCapturedSec(null);
  };

  const handleSaveEdit = async (noteId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    await db.notes.update(noteId, {
      content: trimmed,
      updatedAt: Date.now(),
    });
    setEditingId(null);
    setEditDraft('');
  };

  const sortedNotes = [...notes]
    .filter((n) => n.itemId === item.id)
    .sort((a, b) => Number(a.anchorValue || 0) - Number(b.anchorValue || 0));

  const effectiveAnchor = capturedSec ?? Math.max(0, Math.floor(liveTime - 15));

  return (
    <div className="min-h-screen bg-[var(--inkly-bg)] text-[var(--inkly-ink)] pb-24">
      <header className="sticky top-0 z-20 bg-[var(--inkly-elevated)]/95 backdrop-blur border-b border-[var(--inkly-border)] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg hover:bg-[var(--inkly-surface)]"
            title="Back to library"
            aria-label="Back to library"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-serif text-base font-semibold truncate">{item.title}</h1>
            <p className="text-[11px] font-mono text-[var(--inkly-muted)] tabular-nums">
              {formatSeconds(liveTime)}
              {liveDuration > 0 ? ` / ${formatSeconds(liveDuration)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={rate}
            onChange={(e) => applyRate(parseFloat(e.target.value))}
            aria-label="Playback speed"
            className="inkly-select pl-2.5 py-1.5 text-xs font-mono"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => exportItemNotesAsMarkdown(item.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)]"
          >
            <Download className="w-3.5 h-3.5" />
            Export .md
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* YouTube Player Surface */}
        {item.type === 'yt' && ytId && (
          <div className="space-y-2.5">
            {ytOffline ? (
              <div className="aspect-video w-full rounded-xl border border-[var(--inkly-border)] bg-[var(--inkly-surface)] flex flex-col items-center justify-center p-6 text-center space-y-2">
                <WifiOff className="w-7 h-7 text-[var(--inkly-muted)]" />
                <p className="text-sm font-medium">YouTube requires an active internet connection.</p>
                <p className="text-xs text-[var(--inkly-muted)]">
                  Your saved timestamped notes below remain fully accessible offline.
                </p>
              </div>
            ) : (
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-[var(--inkly-border)] bg-black shadow-sm">
                <iframe
                  ref={ytFrameRef}
                  src={initialYtEmbedUrl}
                  title={item.title}
                  referrerPolicy="strict-origin-when-cross-origin"
                  onLoad={() => {
                    sendYouTubeListeningHandshake(ytFrameRef.current);
                    if (rate !== 1) {
                      sendYouTubeCommand(ytFrameRef.current, 'setPlaybackRate', [rate]);
                    }
                  }}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => sendYouTubeCommand(ytFrameRef.current, 'playVideo', [])}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]"
                >
                  <Play className="w-3 h-3" /> Play
                </button>
                <button
                  type="button"
                  onClick={() => sendYouTubeCommand(ytFrameRef.current, 'pauseVideo', [])}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]"
                >
                  <Pause className="w-3 h-3" /> Pause
                </button>
                <button
                  type="button"
                  onClick={() => skipBy(-15)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--inkly-border)] font-mono hover:bg-[var(--inkly-surface)]"
                >
                  <RotateCcw className="w-3 h-3" /> 15s
                </button>
                <button
                  type="button"
                  onClick={() => skipBy(15)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--inkly-border)] font-mono hover:bg-[var(--inkly-surface)]"
                >
                  15s <RotateCw className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Local Video Surface */}
        {item.type === 'video' && (
          <div className="space-y-2.5">
            <div className="rounded-xl overflow-hidden border border-[var(--inkly-border)] bg-black">
              {videoUrl ? (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  controls
                  playsInline
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    if (Number.isFinite(el.duration)) {
                      setDurationSec(el.duration);
                      db.items
                        .update(item.id, { totalUnits: Math.round(el.duration) })
                        .catch(() => undefined);
                    }
                    const resume = initialSeekSeconds ?? item.lastUnit;
                    if (resume > 0) {
                      el.currentTime = resume;
                    }
                    el.playbackRate = rate;
                  }}
                  onTimeUpdate={(e) => {
                    setCurrentSec(e.currentTarget.currentTime);
                  }}
                  onPause={(e) => {
                    const el = e.currentTarget;
                    const dur = el.duration || 1;
                    db.items
                      .update(item.id, {
                        lastUnit: Math.floor(el.currentTime),
                        progress: Math.min(1, el.currentTime / dur),
                      })
                      .catch(() => undefined);
                  }}
                  className="w-full max-h-[65vh]"
                />
              ) : (
                <div className="py-20 text-center text-sm text-white/70">
                  Loading local video...
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => skipBy(-15)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--inkly-border)] font-mono hover:bg-[var(--inkly-surface)]"
              >
                <RotateCcw className="w-3.5 h-3.5" /> 15s
              </button>
              <button
                type="button"
                onClick={() => skipBy(15)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--inkly-border)] font-mono hover:bg-[var(--inkly-surface)]"
              >
                15s <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Local Audio Surface */}
        {item.type === 'audio' && (
          <div className="border border-[var(--inkly-border)] rounded-2xl p-6 sm:p-8 bg-[var(--inkly-surface)]/70 space-y-5">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-[var(--inkly-ink)] text-[var(--inkly-bg)] flex items-center justify-center shrink-0">
                <Headphones className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-xl font-semibold truncate">{item.title}</h2>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={0}
                max={liveDuration || item.totalUnits || 1}
                value={liveTime}
                onChange={(e) => audioPlayer.seekTo(parseFloat(e.target.value))}
                aria-label="Audio seekbar"
                className="w-full accent-[var(--inkly-ink)] cursor-pointer"
              />
              <div className="flex justify-between text-xs font-mono text-[var(--inkly-muted)] tabular-nums">
                <span>{formatSeconds(liveTime)}</span>
                <span>{formatSeconds(liveDuration)}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => audioPlayer.skipBy(-15)}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-mono border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-elevated)]"
              >
                <RotateCcw className="w-4 h-4" /> 15s
              </button>
              <button
                type="button"
                onClick={audioPlayer.togglePlay}
                aria-label={audioPlayer.isPlaying ? 'Pause' : 'Play'}
                className="w-12 h-12 rounded-full bg-[var(--inkly-ink)] text-[var(--inkly-bg)] flex items-center justify-center hover:opacity-90"
              >
                {audioPlayer.isPlaying ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => audioPlayer.skipBy(15)}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-mono border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-elevated)]"
              >
                15s <RotateCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* -15s Note Here Bar */}
        <div className="border border-[var(--inkly-border)] rounded-xl p-4 bg-[var(--inkly-surface)]/55 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Timestamped Marginalia</h3>
            <div className="flex items-center gap-2">
              {capturedSec !== null && (
                <button
                  type="button"
                  onClick={() => setCapturedSec(null)}
                  className="text-[11px] font-mono text-[var(--inkly-muted)] underline"
                >
                  Unfreeze
                </button>
              )}
              <button
                id="note-here-minus-15s-btn"
                type="button"
                onClick={freezeAnchorAtCurrentMinus15}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Note Here (-15s · {formatSeconds(Math.max(0, liveTime - 15))})
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveTimestampNote} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={noteDraft}
              onFocus={() => {
                if (capturedSec === null && noteDraft.length === 0) {
                  freezeAnchorAtCurrentMinus15();
                }
              }}
              onChange={(e) => {
                if (capturedSec === null) freezeAnchorAtCurrentMinus15();
                setNoteDraft(e.target.value);
              }}
              placeholder={`Write note anchored at ${formatSeconds(effectiveAnchor)}...`}
              className="flex-1 px-3 py-2 text-sm bg-[var(--inkly-bg)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90"
            >
              Save @ {formatSeconds(effectiveAnchor)}
            </button>
          </form>
        </div>

        {/* Timestamped Notes List */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-mono uppercase tracking-wider text-[var(--inkly-muted)]">
            Anchored Notes ({sortedNotes.length})
          </h3>
          {sortedNotes.length === 0 ? (
            <p className="text-sm text-[var(--inkly-muted)] italic">
              No timestamped notes yet. Tap “Note Here (-15s)” while listening.
            </p>
          ) : (
            <div className="space-y-2">
              {sortedNotes.map((note) => {
                const sec = Number(note.anchorValue) || 0;
                const isEditing = editingId === note.id;
                return (
                  <div
                    key={note.id}
                    className="flex items-start justify-between gap-3 border border-[var(--inkly-border)] rounded-xl p-3.5 bg-[var(--inkly-elevated)]"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => seekToSecond(sec)}
                        className="px-2 py-1 text-xs font-mono rounded bg-[var(--inkly-ink)] text-[var(--inkly-bg)] shrink-0 hover:opacity-90"
                        title="Jump playback to this second"
                      >
                        {formatSeconds(sec)}
                      </button>
                      {isEditing ? (
                        <div className="flex-1 space-y-2">
                          <textarea
                            rows={2}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-sm bg-[var(--inkly-bg)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 text-xs text-[var(--inkly-muted)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(note.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-md"
                            >
                              <Check className="w-3 h-3" /> Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className="inkly-prose text-sm leading-relaxed [&>p]:mb-1 [&>p:last-child]:mb-0"
                          dangerouslySetInnerHTML={{ __html: renderNoteMarkdown(note.content) }}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(note.id);
                          setEditDraft(note.content);
                        }}
                        className="p-1 text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
                        title="Edit note"
                        aria-label="Edit note"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onDeleteNote ? onDeleteNote(note) : db.notes.delete(note.id)
                        }
                        className="p-1 text-[var(--inkly-muted)] hover:text-red-700"
                        title="Delete note"
                        aria-label="Delete note"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
