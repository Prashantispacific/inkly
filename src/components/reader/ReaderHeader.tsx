import {
  ArrowLeft,
  Bookmark,
  BookOpenText,
  Code2,
  Columns2,
  ListTree,
  Lock,
  MapPin,
  MessageSquare,
  Moon,
  ScrollText,
  Search,
  Settings2,
  Sun,
  Unlock,
} from 'lucide-react';
import type { ItemType, ReaderTheme } from '../../db/schema';

interface ReaderHeaderProps {
  title: string;
  subtitle?: string;
  itemType: ItemType;
  theme: ReaderTheme;
  chromeVisible: boolean;
  isCanvasMode: boolean;
  htmlAllowJs?: boolean;
  pdfMode?: 'canvas' | 'reflow';
  epubLayout?: 'paginated' | 'scrolled';
  pinDropMode: boolean;
  isBookmarked: boolean;
  notesCount: number;
  lockTouch: boolean;
  onBack: () => void;
  onTogglePinDrop: () => void;
  onToggleBookmark: () => void;
  onOpenNotes: () => void;
  onOpenTocSearch: (tab: 'toc' | 'search') => void;
  onToggleLockTouch: () => void;
  onCycleTheme: () => void;
  onToggleHtmlJs?: () => void;
  onTogglePdfMode?: () => void;
  onToggleEpubLayout?: () => void;
  onOpenSettings: () => void;
}

export function ReaderHeader({
  title,
  subtitle,
  itemType,
  theme,
  isCanvasMode,
  htmlAllowJs = true,
  pdfMode = 'canvas',
  epubLayout = 'paginated',
  chromeVisible,
  pinDropMode,
  isBookmarked,
  notesCount,
  lockTouch,
  onBack,
  onTogglePinDrop,
  onToggleBookmark,
  onOpenNotes,
  onOpenTocSearch,
  onToggleLockTouch,
  onCycleTheme,
  onToggleHtmlJs,
  onTogglePdfMode,
  onToggleEpubLayout,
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
        className={`w-full shrink-0 z-30 border-[var(--inkly-border)] bg-[var(--inkly-elevated)]/95 text-[var(--inkly-ink)] backdrop-blur transition-all duration-200 overflow-hidden ${
          chromeVisible
            ? 'h-12 border-b opacity-100'
            : 'h-0 border-b-0 opacity-0 pointer-events-none'
        }`}
      >
        <div className="h-12 px-1.5 sm:px-4 flex items-center justify-between gap-1 sm:gap-2">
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
            <div className="min-w-0 flex-1">
              <h1 className="font-serif text-sm font-semibold truncate leading-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="hidden sm:block text-[10px] font-mono text-[var(--inkly-muted)] truncate leading-tight">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {/* Contextual Format Mode Toggle */}
            {itemType === 'html' && onToggleHtmlJs && (
              <button
                type="button"
                id="reader-html-js-btn"
                onClick={onToggleHtmlJs}
                title={
                  htmlAllowJs
                    ? 'Interactive JS enabled (click to switch to Clean Reader)'
                    : 'Clean Reader (JS off — click to enable HTML scripts & styles)'
                }
                aria-label={htmlAllowJs ? 'Turn off JavaScript mode' : 'Turn on JavaScript mode'}
                className={`inline-flex items-center gap-1 h-7 sm:h-8 px-2 text-[10px] sm:text-[11px] font-mono rounded-lg border transition-colors whitespace-nowrap ${
                  htmlAllowJs
                    ? 'border-[var(--inkly-accent)] bg-[var(--inkly-surface)] text-[var(--inkly-ink)]'
                    : 'border-[var(--inkly-border)] text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
                }`}
              >
                <Code2 className="w-3 h-3 text-[var(--inkly-accent)]" />
                <span>{htmlAllowJs ? 'JS On' : 'JS Off'}</span>
              </button>
            )}

            {itemType === 'pdf' && onTogglePdfMode && (
              <button
                type="button"
                id="reader-pdf-mode-btn"
                onClick={onTogglePdfMode}
                title={pdfMode === 'canvas' ? 'Switch to Smart Reflow text' : 'Switch to E-Paper Canvas'}
                className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-mono rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] whitespace-nowrap"
              >
                {pdfMode === 'canvas' ? (
                  <>
                    <ScrollText className="w-3 h-3" />
                    <span>Canvas</span>
                  </>
                ) : (
                  <>
                    <BookOpenText className="w-3 h-3" />
                    <span>Reflow</span>
                  </>
                )}
              </button>
            )}

            {itemType === 'epub' && onToggleEpubLayout && (
              <button
                type="button"
                id="reader-epub-layout-btn"
                onClick={onToggleEpubLayout}
                title={epubLayout === 'paginated' ? 'Switch to continuous scroll' : 'Switch to paginated pages'}
                className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-mono rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] whitespace-nowrap"
              >
                {epubLayout === 'paginated' ? (
                  <>
                    <Columns2 className="w-3 h-3" />
                    <span>Pages</span>
                  </>
                ) : (
                  <>
                    <ScrollText className="w-3 h-3" />
                    <span>Scroll</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              id="reader-toc-btn"
              onClick={() => onOpenTocSearch('toc')}
              title="Table of Contents"
              aria-label="Table of Contents"
              className="w-7 sm:w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
            >
              <ListTree className="w-4 h-4" />
            </button>

            <button
              type="button"
              id="reader-search-btn"
              onClick={() => onOpenTocSearch('search')}
              title="Search in book"
              aria-label="Search in book"
              className="w-7 sm:w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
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
                className={`w-7 sm:w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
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
              className="w-7 sm:w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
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
              className={`hidden md:inline-flex items-center justify-center w-8 h-8 rounded-lg ${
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
              className="w-7 sm:w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
            >
              {theme === 'oled' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              id="reader-settings-btn"
              onClick={onOpenSettings}
              title="Reader settings"
              aria-label="Reader settings"
              className="w-7 sm:w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--inkly-surface)]"
            >
              <Settings2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
