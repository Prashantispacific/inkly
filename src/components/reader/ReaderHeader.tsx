import {
  ArrowLeft,
  Bookmark,
  ListTree,
  Lock,
  MapPin,
  Maximize2,
  MessageSquare,
  Minus,
  Moon,
  Plus,
  Search,
  Settings2,
  Sun,
  Unlock,
} from 'lucide-react';
import type { ItemType, ReaderTheme } from '../../db/schema';

interface ReaderHeaderProps {
  title: string;
  itemType: ItemType;
  theme: ReaderTheme;
  chromeVisible: boolean;
  isCanvasMode: boolean;
  isReflowMode: boolean;
  zoom: number;
  fontSize: number;
  fitMode: 'width' | 'page';
  pinDropMode: boolean;
  isBookmarked: boolean;
  notesCount: number;
  lockTouch: boolean;
  onBack: () => void;
  onAdjustSize: (delta: number) => void;
  onToggleFit: () => void;
  onTogglePinDrop: () => void;
  onToggleBookmark: () => void;
  onOpenNotes: () => void;
  onOpenTocSearch: (tab: 'toc' | 'search') => void;
  onToggleLockTouch: () => void;
  onCycleTheme: () => void;
  onOpenSettings: () => void;
}

export function ReaderHeader({
  title,
  theme,
  isCanvasMode,
  isReflowMode,
  chromeVisible,
  zoom,
  fontSize,
  fitMode,
  pinDropMode,
  isBookmarked,
  notesCount,
  lockTouch,
  onBack,
  onAdjustSize,
  onToggleFit,
  onTogglePinDrop,
  onToggleBookmark,
  onOpenNotes,
  onOpenTocSearch,
  onToggleLockTouch,
  onCycleTheme,
  onOpenSettings,
}: ReaderHeaderProps) {
  return (
    <>
      {!chromeVisible && lockTouch && (
        <div className="fixed top-3 right-3 z-40">
          <button
            type="button"
            onClick={onToggleLockTouch}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono rounded-full bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] shadow-md"
          >
            <Lock className="w-3 h-3 text-[var(--inkly-accent)]" />
            Touch Locked · Unlock
          </button>
        </div>
      )}

      <header
        aria-hidden={!chromeVisible}
        className={`fixed top-0 inset-x-0 z-30 h-12 border-b border-[var(--inkly-border)] bg-[var(--inkly-elevated)]/95 text-[var(--inkly-ink)] backdrop-blur px-1.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2 transition-all duration-200 ${
          chromeVisible
            ? 'translate-y-0 opacity-100'
            : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)] transition-colors shrink-0"
            title="Back to shelf"
            aria-label="Back to library"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h1 className="font-serif text-sm font-semibold truncate min-w-0">
            {title}
          </h1>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {(isCanvasMode || isReflowMode) && (
            <div className="hidden md:flex items-center border border-[var(--inkly-border)] rounded-lg overflow-hidden mr-1">
              <button
                type="button"
                id="reader-size-down-btn"
                onClick={() => onAdjustSize(-1)}
                title={isCanvasMode ? 'Zoom out' : 'Smaller text'}
                className="px-2 py-1 text-xs font-mono hover:bg-[var(--inkly-surface)]"
              >
                {isCanvasMode ? <Minus className="w-3.5 h-3.5" /> : 'A-'}
              </button>
              <span className="px-1.5 text-[11px] font-mono text-[var(--inkly-muted)] border-x border-[var(--inkly-border)] tabular-nums">
                {isCanvasMode ? `${Math.round(zoom * 100)}%` : `${fontSize}px`}
              </span>
              <button
                type="button"
                id="reader-size-up-btn"
                onClick={() => onAdjustSize(1)}
                title={isCanvasMode ? 'Zoom in' : 'Larger text'}
                className="px-2 py-1 text-xs font-mono hover:bg-[var(--inkly-surface)]"
              >
                {isCanvasMode ? <Plus className="w-3.5 h-3.5" /> : 'A+'}
              </button>
            </div>
          )}

          {isCanvasMode && (
            <button
              type="button"
              onClick={onToggleFit}
              title={fitMode === 'width' ? 'Fit whole page to screen' : 'Fit page to width'}
              className={`hidden md:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded-lg border border-[var(--inkly-border)] ${
                fitMode === 'width' ? 'bg-[var(--inkly-surface)]' : 'hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <Maximize2 className="w-3 h-3" />
              {fitMode === 'width' ? 'Width' : 'Fit'}
            </button>
          )}

          <button
            type="button"
            id="reader-toc-btn"
            onClick={() => onOpenTocSearch('toc')}
            title="Table of Contents"
            aria-label="Table of Contents"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
          >
            <ListTree className="w-4 h-4" />
          </button>

          <button
            type="button"
            id="reader-search-btn"
            onClick={() => onOpenTocSearch('search')}
            title="Search in book"
            aria-label="Search in book"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
          >
            <Search className="w-4 h-4" />
          </button>

          {isCanvasMode && (
            <button
              type="button"
              id="reader-pin-mode-btn"
              onClick={onTogglePinDrop}
              title="Drop spatial pin on page"
              aria-label="Drop spatial pin on page"
              className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
                pinDropMode
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <MapPin className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            id="reader-bookmark-btn"
            onClick={onToggleBookmark}
            title={isBookmarked ? 'Remove bookmark on this page' : 'Bookmark current page'}
            aria-label={isBookmarked ? 'Remove bookmark on this page' : 'Bookmark current page'}
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
          >
            <Bookmark
              className="w-4 h-4"
              style={
                isBookmarked
                  ? { fill: 'var(--inkly-accent)', color: 'var(--inkly-accent)' }
                  : undefined
              }
            />
          </button>

          <button
            type="button"
            id="reader-notes-btn"
            onClick={onOpenNotes}
            title="Notes & Export (N)"
            className="inline-flex items-center gap-1 h-8 px-2 text-xs font-mono rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] tabular-nums"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            {notesCount}
          </button>

          <button
            type="button"
            id="reader-touch-lock-btn"
            onClick={onToggleLockTouch}
            title={lockTouch ? 'Unlock touch' : 'Lock touch'}
            className={`hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg ${
              lockTouch
                ? 'bg-[var(--inkly-surface)] text-[var(--inkly-accent)]'
                : 'hover:bg-[var(--inkly-surface)]'
            }`}
          >
            {lockTouch ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>

          <button
            type="button"
            id="reader-theme-btn"
            onClick={onCycleTheme}
            title={`Switch paper theme (${theme === 'kindle' ? 'E-Paper' : theme === 'sepia' ? 'Sepia' : 'OLED Night'})`}
            aria-label="Switch theme"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
          >
            {theme === 'oled' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            id="reader-settings-btn"
            onClick={onOpenSettings}
            title="Reader settings"
            aria-label="Reader settings"
            className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
          >
            <Settings2 className="w-4 h-4" />
          </button>
        </div>
      </header>
    </>
  );
}
