import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Highlighter,
  Maximize2,
  Minus,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import type { ItemType } from '../../db/schema';
import { clamp } from '../../utils/formatters';

interface ReaderFooterProps {
  itemType: ItemType;
  currentPage: number;
  totalPages: number;
  printedPageLabel?: string;
  pct: number;
  isCanvasMode: boolean;
  isReflowMode: boolean;
  zoom: number;
  fontSize: number;
  fitMode: 'width' | 'page';
  splitSpread: boolean;
  spreadSide: 'left' | 'right';
  chromeVisible: boolean;
  scrubberOpen: boolean;
  highlightPenMode?: boolean;
  onTurnPage: (delta: number) => void;
  onJumpToPage: (page: number) => void;
  onAdjustSize: (delta: number) => void;
  onResetZoom: () => void;
  onToggleFit: () => void;
  onToggleHighlightPen?: () => void;
  onToggleSpreadSide: () => void;
  onToggleScrubber: () => void;
  onShowChrome: () => void;
}

export function ReaderFooter({
  itemType,
  currentPage,
  totalPages,
  printedPageLabel,
  pct,
  isCanvasMode,
  isReflowMode,
  zoom,
  fontSize,
  fitMode,
  splitSpread,
  spreadSide,
  chromeVisible,
  scrubberOpen,
  highlightPenMode = false,
  onTurnPage,
  onJumpToPage,
  onAdjustSize,
  onResetZoom,
  onToggleFit,
  onToggleHighlightPen,
  onToggleSpreadSide,
  onToggleScrubber,
  onShowChrome,
}: ReaderFooterProps) {
  const [pageJumpOpen, setPageJumpOpen] = useState(false);
  const [pageJumpDraft, setPageJumpDraft] = useState('');

  const isPaged = itemType === 'pdf' || itemType === 'book-capture';

  return (
    <>
      {!chromeVisible && (
        <button
          type="button"
          onClick={onShowChrome}
          data-no-tap="true"
          aria-label="Show reading controls"
          className="fixed bottom-2.5 right-2.5 z-30 px-2.5 py-1 text-[10px] font-mono tabular-nums rounded-full bg-[var(--inkly-elevated)]/85 text-[var(--inkly-muted)] border border-[var(--inkly-border)] shadow-sm backdrop-blur opacity-65 hover:opacity-100"
        >
          {isPaged ? `p. ${currentPage} / ${totalPages}` : `${pct}%`}
        </button>
      )}

      <footer
        aria-hidden={!chromeVisible}
        className={`fixed bottom-0 inset-x-0 z-30 border-t border-[var(--inkly-border)] bg-[var(--inkly-elevated)]/95 text-[var(--inkly-ink)] backdrop-blur transition-all duration-200 ${
          chromeVisible
            ? 'translate-y-0 opacity-100'
            : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Subtle hairline reading progress */}
        <div className="h-[2px] w-full bg-[var(--inkly-border)]/60">
          <div
            className="h-full transition-all duration-200"
            style={{ width: `${pct}%`, backgroundColor: 'var(--inkly-accent)' }}
          />
        </div>

        <div className="px-2 sm:px-4 h-11 flex items-center justify-between gap-1.5 text-[11px] font-mono tabular-nums">
          <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
            {isPaged ? (
              <>
                <button
                  type="button"
                  id="reader-prev-page-btn"
                  disabled={currentPage <= 1 && (!splitSpread || spreadSide === 'left')}
                  onClick={() => onTurnPage(-1)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)] disabled:opacity-30 shrink-0"
                  title="Previous page"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {pageJumpOpen ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const parsed = parseInt(pageJumpDraft, 10);
                      if (!Number.isNaN(parsed)) {
                        onJumpToPage(clamp(parsed, 1, totalPages));
                      }
                      setPageJumpOpen(false);
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <span>p.</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      autoFocus
                      value={pageJumpDraft}
                      onChange={(e) => setPageJumpDraft(e.target.value)}
                      onBlur={() => setPageJumpOpen(false)}
                      aria-label="Jump to page number"
                      className="w-12 px-1 py-0.5 text-center rounded border border-[var(--inkly-border)] bg-[var(--inkly-surface)] focus:outline-none"
                    />
                    <span>/ {totalPages}</span>
                  </form>
                ) : (
                  <button
                    type="button"
                    id="reader-page-indicator"
                    onClick={() => {
                      setPageJumpDraft(String(currentPage));
                      setPageJumpOpen(true);
                    }}
                    title="Tap to enter page number"
                    className="px-1.5 py-1 rounded-lg hover:bg-[var(--inkly-surface)] truncate"
                  >
                    p. {currentPage} / {totalPages}
                    {printedPageLabel ? ` (${printedPageLabel})` : ''}
                  </button>
                )}

                {splitSpread && (
                  <button
                    type="button"
                    id="reader-spread-side-btn"
                    onClick={onToggleSpreadSide}
                    title="Switch spread half"
                    className="px-1.5 py-0.5 rounded border border-[var(--inkly-border)] bg-[var(--inkly-surface)] hover:border-[var(--inkly-ink)] shrink-0"
                  >
                    {spreadSide === 'left' ? 'L' : 'R'}
                  </button>
                )}

                <button
                  type="button"
                  id="reader-next-page-btn"
                  disabled={currentPage >= totalPages && (!splitSpread || spreadSide === 'right')}
                  onClick={() => onTurnPage(1)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)] disabled:opacity-30 shrink-0"
                  title="Next page"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                {totalPages > 3 && (
                  <button
                    type="button"
                    id="reader-scrubber-btn"
                    onClick={onToggleScrubber}
                    title="Page scrubber"
                    aria-label="Page scrubber"
                    className={`w-7 h-7 flex items-center justify-center rounded-lg shrink-0 ${
                      scrubberOpen ? 'bg-[var(--inkly-surface)]' : 'hover:bg-[var(--inkly-surface)]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            ) : (
              <span className="px-1.5">{pct}% read</span>
            )}
          </div>

          {/* Right Thumb Controls: Highlighter Pen, Zoom / Fit or Text Size */}
          <div className="flex items-center gap-1 shrink-0">
            {isCanvasMode && (
              <>
                {onToggleHighlightPen && (
                  <button
                    type="button"
                    id="reader-highlighter-btn"
                    onClick={onToggleHighlightPen}
                    title={highlightPenMode ? 'Exit highlighter pen' : 'Highlighter pen (drag to highlight)'}
                    aria-label="Highlighter pen"
                    className={`w-7 h-7 flex items-center justify-center rounded-lg border border-[var(--inkly-border)] ${
                      highlightPenMode
                        ? 'bg-[var(--inkly-accent)] text-[var(--inkly-bg)] border-[var(--inkly-accent)]'
                        : 'hover:bg-[var(--inkly-surface)]'
                    }`}
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                  </button>
                )}

                <div className="inkly-pill-group inline-flex items-center overflow-hidden">
                  <button
                    type="button"
                    id="reader-footer-zoom-out"
                    onClick={() => onAdjustSize(-1)}
                    aria-label="Zoom out"
                    title="Zoom out"
                    className="w-7 h-7 flex items-center justify-center hover:bg-[var(--inkly-surface)]"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    id="reader-zoom-reset-btn"
                    onClick={onResetZoom}
                    title={Math.abs(zoom - 1) > 0.02 ? 'Reset zoom to 100%' : 'Current zoom'}
                    aria-label={`Zoom ${Math.round(zoom * 100)}%`}
                    className={`px-1.5 h-7 text-[11px] border-x border-[var(--inkly-border)] ${
                      Math.abs(zoom - 1) > 0.02
                        ? 'text-[var(--inkly-accent)] font-semibold'
                        : 'text-[var(--inkly-muted)]'
                    }`}
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    id="reader-footer-zoom-in"
                    onClick={() => onAdjustSize(1)}
                    aria-label="Zoom in"
                    title="Zoom in"
                    className="w-7 h-7 flex items-center justify-center hover:bg-[var(--inkly-surface)]"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <button
                  type="button"
                  id="reader-footer-fit-btn"
                  onClick={onToggleFit}
                  title={fitMode === 'width' ? 'Fit whole page to screen' : 'Fit page to width'}
                  aria-label={fitMode === 'width' ? 'Fit whole page' : 'Fit width'}
                  className={`h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-[var(--inkly-border)] ${
                    fitMode === 'page'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                      : 'hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  <Maximize2 className="w-3 h-3" />
                  <span className="hidden sm:inline">{fitMode === 'width' ? 'Width' : 'Fit'}</span>
                </button>
              </>
            )}

            {isReflowMode && (
              <div className="inkly-pill-group inline-flex items-center overflow-hidden">
                <button
                  type="button"
                  id="reader-footer-font-down"
                  onClick={() => onAdjustSize(-1)}
                  aria-label="Smaller text"
                  className="px-2 h-7 hover:bg-[var(--inkly-surface)]"
                >
                  A-
                </button>
                <span className="px-1.5 text-[11px] text-[var(--inkly-muted)] border-x border-[var(--inkly-border)]">
                  {fontSize}px
                </span>
                <button
                  type="button"
                  id="reader-footer-font-up"
                  onClick={() => onAdjustSize(1)}
                  aria-label="Larger text"
                  className="px-2 h-7 hover:bg-[var(--inkly-surface)]"
                >
                  A+
                </button>
              </div>
            )}
          </div>
        </div>
      </footer>
    </>
  );
}
