import { useState } from 'react';
import { BookmarkPlus, Check, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { formatSeconds } from '../../utils/formatters';

interface AudioMiniPlayerProps {
  offsetForReaderFooter?: boolean;
  offsetForMobileNav?: boolean;
  onOpenFullAudio: (itemId: string) => void;
}

const RATES = [0.75, 1.0, 1.25, 1.5, 2.0];

export function AudioMiniPlayer({
  offsetForReaderFooter = false,
  offsetForMobileNav = false,
  onOpenFullAudio,
}: AudioMiniPlayerProps) {
  const {
    activeItem,
    isPlaying,
    currentTime,
    duration,
    playbackRate,
    togglePlay,
    seekTo,
    skipBy,
    setRate,
    stopAndClose,
    dropTimestampNote,
  } = useAudioPlayer();

  const [toast, setToast] = useState<string | null>(null);
  const [quickDraftOpen, setQuickDraftOpen] = useState(false);
  const [frozenTime, setFrozenTime] = useState<number>(0);
  const [draftText, setDraftText] = useState('');

  if (!activeItem) return null;

  const cycleRate = () => {
    const idx = RATES.indexOf(playbackRate);
    const next = RATES[(idx + 1) % RATES.length];
    setRate(next);
  };

  const openQuickNote = () => {
    setFrozenTime(currentTime);
    setDraftText('');
    setQuickDraftOpen(true);
  };

  const handleSaveQuickNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = await dropTimestampNote(draftText, frozenTime);
    setQuickDraftOpen(false);
    setDraftText('');
    if (note) {
      setToast(`Pinned @ ${note.contextLabel}`);
      setTimeout(() => setToast(null), 2200);
    }
  };

  return (
    <div
      className={`fixed ${
        offsetForReaderFooter
          ? 'bottom-14'
          : offsetForMobileNav
          ? 'bottom-16 md:bottom-3'
          : 'bottom-3'
      } left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl space-y-2`}
    >
      {quickDraftOpen && (
        <form
          onSubmit={handleSaveQuickNote}
          className="bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] shadow-xl rounded-xl p-2.5 flex items-center gap-2"
        >
          <span className="text-[11px] font-mono px-2 py-1 rounded bg-[var(--inkly-surface)] border border-[var(--inkly-border)] shrink-0">
            @ {formatSeconds(Math.max(0, Math.floor(frozenTime - 15)))}
          </span>
          <input
            type="text"
            autoFocus
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Quick note (optional)..."
            className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-[var(--inkly-bg)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)] shrink-0"
          >
            <Check className="w-3 h-3" /> Save
          </button>
          <button
            type="button"
            onClick={() => setQuickDraftOpen(false)}
            className="p-1 text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      <div className="bg-[var(--inkly-elevated)]/95 text-[var(--inkly-ink)] backdrop-blur border border-[var(--inkly-border)] shadow-lg rounded-xl px-3.5 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            className="w-8 h-8 rounded-full bg-[var(--inkly-ink)] text-[var(--inkly-bg)] flex items-center justify-center shrink-0 hover:opacity-90"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenFullAudio(activeItem.id)}
                className="text-xs font-medium truncate hover:underline text-left"
              >
                {activeItem.title}
              </button>
              <span className="text-[11px] font-mono text-[var(--inkly-muted)] shrink-0 tabular-nums">
                {formatSeconds(currentTime)} / {formatSeconds(duration || activeItem.totalUnits || 0)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={duration || activeItem.totalUnits || 1}
              value={currentTime}
              onChange={(e) => seekTo(parseFloat(e.target.value))}
              aria-label="Audio progress"
              className="w-full h-1 mt-1 accent-[var(--inkly-ink)] cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => skipBy(-15)}
              title="Rewind 15s"
              className="p-1.5 rounded-md text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => skipBy(15)}
              title="Forward 15s"
              className="p-1.5 rounded-md text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={cycleRate}
              title="Playback speed"
              className="px-1.5 py-1 text-[11px] font-mono rounded-md border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]"
            >
              {playbackRate}×
            </button>
            <button
              type="button"
              onClick={openQuickNote}
              title="Note Here (-15s)"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[var(--inkly-ink)] text-[var(--inkly-bg)] hover:opacity-90"
            >
              <BookmarkPlus className="w-3 h-3" />
              <span className="hidden sm:inline">-15s</span>
            </button>
            <button
              type="button"
              onClick={stopAndClose}
              title="Close mini-player"
              className="p-1.5 rounded-md text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {toast && (
          <div className="mt-1.5 text-[11px] font-mono text-[var(--inkly-accent)] text-right">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
