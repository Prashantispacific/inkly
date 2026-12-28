import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Download,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { db, getOrCreateReaderState, updateReaderState, type LibraryItem, type Note } from '../../db/schema';
import { createObjectUrlForUri } from '../../services/storageService';
import { buildYouTubeEmbedUrl, parseYouTubeId } from '../../engines/youtube';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { createId, formatSeconds } from '../../utils/formatters';

interface MediaPlayerViewProps {
  item: LibraryItem;
  notes: Note[];
  initialSeekSeconds?: number;
  onBack: () => void;
}

const SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0, 2.5];

export function MediaPlayerView({
  item,
  notes,
  initialSeekSeconds,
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

  const ytId = item.type === 'yt' ? parseYouTubeId(item.fileUriOrUrl) : null;
  const [ytStart, setYtStart] = useState<number>(initialSeekSeconds ?? item.lastUnit ?? 0);

  // Load reader state speed
  useEffect(() => {
    getOrCreateReaderState(item.id).then((st) => {
      setRate(st.playbackRate || 1.0);
    });
  }, [item.id]);

  // If audio item, hand off to persistent AudioPlayerProvider
  useEffect(() => {
    if (item.type === 'audio') {
      audioPlayer.playItem(item, initialSeekSeconds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, initialSeekSeconds]);

  // If local video, resolve Blob URL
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
      ytFrameRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
        '*'
      );
    }, 1000);

    return () => {
      window.removeEventListener('message', handleMsg);
      clearInterval(pollTimer);
    };
  }, [item.type, ytId]);

  const liveTime = item.type === 'audio' ? audioPlayer.currentTime : currentSec;
  const liveDuration = item.type === 'audio' ? audioPlayer.duration : durationSec;

  const seekToSecond = (sec: number) => {
    const target = Math.max(0, Math.floor(sec));
    if (item.type === 'audio') {
      audioPlayer.seekTo(target);
    } else if (item.type === 'video' && videoRef.current) {
      videoRef.current.currentTime = target;
      videoRef.current.play().catch(() => undefined);
    } else if (item.type === 'yt') {
      ytFrameRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [target, true] }),
        '*'
      );
      setYtStart(target);
      setCurrentSec(target);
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
      ytFrameRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [nextRate] }),
        '*'
      );
    }
  };

  const handleTriggerNoteHere = () => {
    const anchor = Math.max(0, Math.floor(liveTime - 15));
    setCapturedSec(anchor);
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

  const sortedNotes = [...notes]
    .filter((n) => n.itemId === item.id)
    .sort((a, b) => Number(a.anchorValue || 0) - Number(b.anchorValue || 0));

  return (
    <div className="min-h-screen bg-[#F4F1EA] text-[#222222] pb-24">
      <header className="sticky top-0 z-20 bg-[#F4F1EA]/95 backdrop-blur border-b border-[#DDD7CB] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg hover:bg-[#ECE8DF] text-[#222222]"
            title="Back to library"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-serif text-base font-semibold truncate">{item.title}</h1>
            <p className="text-[11px] font-mono text-[#6B6860]">
              {item.type.toUpperCase()} · {formatSeconds(liveTime)}
              {liveDuration > 0 ? ` / ${formatSeconds(liveDuration)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={rate}
            onChange={(e) => applyRate(parseFloat(e.target.value))}
            aria-label="Playback speed"
            className="px-2 py-1.5 text-xs font-mono bg-[#ECE8DF] border border-[#DDD7CB] rounded-lg"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#DDD7CB] rounded-lg hover:bg-[#ECE8DF]"
          >
            <Download className="w-3.5 h-3.5" />
            Export .md
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Player Surface */}
        {item.type === 'yt' && ytId && (
          <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#DDD7CB] bg-black shadow-sm">
            <iframe
              ref={ytFrameRef}
              src={buildYouTubeEmbedUrl(ytId, ytStart)}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>
        )}

        {item.type === 'video' && (
          <div className="rounded-xl overflow-hidden border border-[#DDD7CB] bg-black">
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
                    db.items.update(item.id, { totalUnits: Math.round(el.duration) }).catch(() => undefined);
                  }
                  if ((initialSeekSeconds ?? item.lastUnit) > 0) {
                    el.currentTime = initialSeekSeconds ?? item.lastUnit;
                  }
                  el.playbackRate = rate;
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurrentSec(t);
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
              <div className="py-20 text-center text-sm text-[#F4F1EA]/70">Loading local video...</div>
            )}
          </div>
        )}

        {item.type === 'audio' && (
          <div className="border border-[#DDD7CB] rounded-2xl p-6 sm:p-8 bg-[#ECE8DF]/50 space-y-5">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#222222] text-[#F4F1EA] flex items-center justify-center shrink-0">
                <Headphones className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-xl font-semibold truncate">{item.title}</h2>
                <p className="text-xs text-[#6B6860]">
                  Continues playing in the persistent mini-player while you read documents.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={0}
                max={liveDuration || 1}
                value={liveTime}
                onChange={(e) => audioPlayer.seekTo(parseFloat(e.target.value))}
                className="w-full accent-[#222222] cursor-pointer"
              />
              <div className="flex justify-between text-xs font-mono text-[#6B6860]">
                <span>{formatSeconds(liveTime)}</span>
                <span>{formatSeconds(liveDuration)}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => audioPlayer.skipBy(-15)}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-mono border border-[#DDD7CB] rounded-lg hover:bg-[#ECE8DF]"
              >
                <RotateCcw className="w-4 h-4" /> 15s
              </button>
              <button
                type="button"
                onClick={audioPlayer.togglePlay}
                className="w-12 h-12 rounded-full bg-[#222222] text-[#F4F1EA] flex items-center justify-center hover:bg-[#333333]"
              >
                {audioPlayer.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => audioPlayer.skipBy(15)}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-mono border border-[#DDD7CB] rounded-lg hover:bg-[#ECE8DF]"
              >
                15s <RotateCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* -15s Note Here Bar */}
        <div className="border border-[#DDD7CB] rounded-xl p-4 bg-[#ECE8DF]/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-[#222222]">Timestamped Marginalia</h3>
              <p className="text-xs text-[#6B6860]">
                Stamps 15 seconds earlier so your note lands right before the key sentence.
              </p>
            </div>
            <button
              id="note-here-minus-15s-btn"
              type="button"
              onClick={handleTriggerNoteHere}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg hover:bg-[#333333]"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Note Here (-15s · {formatSeconds(Math.max(0, liveTime - 15))})
            </button>
          </div>

          <form onSubmit={handleSaveTimestampNote} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder={`Write note anchored at ${formatSeconds(
                capturedSec ?? Math.max(0, liveTime - 15)
              )}...`}
              className="flex-1 px-3 py-2 text-sm bg-[#F4F1EA] border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg hover:bg-[#333333]"
            >
              Save @ {formatSeconds(capturedSec ?? Math.max(0, liveTime - 15))}
            </button>
          </form>
        </div>

        {/* Timestamped Notes List */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-mono uppercase tracking-wider text-[#6B6860]">
            Anchored Notes ({sortedNotes.length})
          </h3>
          {sortedNotes.length === 0 ? (
            <p className="text-sm text-[#6B6860] italic">
              No timestamped notes yet. Tap “Note Here (-15s)” while listening.
            </p>
          ) : (
            <div className="space-y-2">
              {sortedNotes.map((note) => {
                const sec = Number(note.anchorValue) || 0;
                return (
                  <div
                    key={note.id}
                    className="flex items-start justify-between gap-3 border border-[#DDD7CB] rounded-xl p-3.5 bg-[#F4F1EA]"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => seekToSecond(sec)}
                        className="px-2 py-1 text-xs font-mono rounded bg-[#222222] text-[#F4F1EA] shrink-0 hover:bg-[#333333]"
                        title="Jump playback to this second"
                      >
                        {formatSeconds(sec)}
                      </button>
                      <p className="text-sm text-[#222222] whitespace-pre-wrap">{note.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => db.notes.delete(note.id)}
                      className="p-1 text-[#6B6860] hover:text-red-800 shrink-0"
                      title="Delete note"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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
