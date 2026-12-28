import { useState } from 'react';
import { BookmarkPlus, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { formatSeconds } from '../../utils/formatters';

interface AudioMiniPlayerProps {
  offsetForReaderFooter?: boolean;
  onOpenFullAudio: (itemId: string) => void;
}

const RATES = [0.75, 1.0, 1.25, 1.5, 2.0];

export function AudioMiniPlayer({
  offsetForReaderFooter = false,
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

  if (!activeItem) return null;

  const cycleRate = () => {
    const idx = RATES.indexOf(playbackRate);
    const next = RATES[(idx + 1) % RATES.length];
    setRate(next);
  };

  const handleQuickNote = async () => {
    const sec = await dropTimestampNote();
    if (sec !== null) {
      setToast(`Pinned @ ${formatSeconds(sec)}`);
      setTimeout(() => setToast(null), 2200);
    }
  };

  return (
    <div
      className={`fixed ${
        offsetForReaderFooter ? 'bottom-12' : 'bottom-3'
      } left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl bg-[#F4F1EA]/95 backdrop-blur border border-[#222222]/20 shadow-lg rounded-xl px-3.5 py-2.5`}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
          className="w-8 h-8 rounded-full bg-[#222222] text-[#F4F1EA] flex items-center justify-center shrink-0 hover:bg-[#333333]"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenFullAudio(activeItem.id)}
              className="text-xs font-medium text-[#222222] truncate hover:underline text-left"
            >
              {activeItem.title}
            </button>
            <span className="text-[11px] font-mono text-[#6B6860] shrink-0">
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
            className="w-full h-1 mt-1 accent-[#222222] cursor-pointer"
          />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => skipBy(-15)}
            title="Rewind 15s"
            className="p-1.5 rounded-md text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => skipBy(15)}
            title="Forward 15s"
            className="p-1.5 rounded-md text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={cycleRate}
            title="Playback speed"
            className="px-1.5 py-1 text-[11px] font-mono rounded-md border border-[#DDD7CB] text-[#222222] hover:bg-[#ECE8DF]"
          >
            {playbackRate}×
          </button>
          <button
            type="button"
            onClick={handleQuickNote}
            title="Note Here (-15s)"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[#222222] text-[#F4F1EA] hover:bg-[#333333]"
          >
            <BookmarkPlus className="w-3 h-3" />
            <span className="hidden sm:inline">-15s</span>
          </button>
          <button
            type="button"
            onClick={stopAndClose}
            title="Close mini-player"
            className="p-1.5 rounded-md text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {toast && (
        <div className="mt-1.5 text-[11px] font-mono text-[#222222] text-right">
          {toast}
        </div>
      )}
    </div>
  );
}
