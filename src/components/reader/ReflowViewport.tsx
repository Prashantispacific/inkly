import { useEffect, useLayoutEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Note, ReaderFont } from '../../db/schema';
import { applyHighlightsToElement } from '../../engines/docEngine';
import type { ReflowBlock } from '../../engines/pdfEngine';

interface ReflowViewportProps {
  mode: 'md' | 'pdf-reflow';
  markdownHtml?: string;
  reflowBlocks?: ReflowBlock[];
  hasBrokenUnicode?: boolean;
  pageNotes: Note[];
  currentPage: number;
  fontFamily: ReaderFont;
  fontSize: number;
  lineHeight: number;
  columnWidthCh: number;
  marginPx: number;
  initialScrollProgress?: number;
  focusedNoteId?: string | null;
  scrollToElementId?: string | null;
  onFocusNote: (noteId: string) => void;
  onSwitchToCanvas?: () => void;
  onInitialScrollRestored?: () => void;
}

export function ReflowViewport({
  mode,
  markdownHtml = '',
  reflowBlocks = [],
  hasBrokenUnicode = false,
  pageNotes,
  currentPage,
  fontFamily,
  fontSize,
  lineHeight,
  columnWidthCh,
  marginPx,
  initialScrollProgress = 0,
  focusedNoteId,
  scrollToElementId,
  onFocusNote,
  onSwitchToCanvas,
  onInitialScrollRestored,
}: ReflowViewportProps) {
  const articleRef = useRef<HTMLElement | null>(null);
  const restoredInitialRef = useRef(false);

  const fontClass =
    fontFamily === 'serif'
      ? 'font-serif'
      : fontFamily === 'mono'
      ? 'font-mono'
      : 'font-sans';

  // Apply text highlights dynamically for PDF Smart Reflow blocks
  useLayoutEffect(() => {
    if (mode !== 'pdf-reflow') return;
    const el = articleRef.current;
    if (!el) return;
    // Remove previous marks before re-applying
    el.querySelectorAll('mark.inkly-highlight').forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
    });
    const textNotes = pageNotes.filter((n) => n.anchorType === 'text');
    if (textNotes.length > 0) {
      applyHighlightsToElement(el, textNotes);
    }
  }, [mode, reflowBlocks, pageNotes]);

  // Restore saved Markdown scroll progress once content is rendered
  useEffect(() => {
    if (mode !== 'md' || restoredInitialRef.current || !markdownHtml) return;
    restoredInitialRef.current = true;
    if (initialScrollProgress > 0.01 && !focusedNoteId) {
      requestAnimationFrame(() => {
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        if (maxScroll > 20) {
          window.scrollTo({ top: Math.round(initialScrollProgress * maxScroll), behavior: 'auto' });
        }
        onInitialScrollRestored?.();
      });
    } else {
      onInitialScrollRestored?.();
    }
  }, [mode, markdownHtml, initialScrollProgress, focusedNoteId, onInitialScrollRestored]);

  // Scroll & pulse focused highlight note
  useEffect(() => {
    if (!focusedNoteId || !articleRef.current) return;
    const mark = articleRef.current.querySelector<HTMLElement>(
      `mark.inkly-highlight[data-note-id="${CSS.escape(focusedNoteId)}"]`
    );
    if (mark) {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      mark.classList.remove('inkly-pulse');
      void mark.offsetWidth;
      mark.classList.add('inkly-pulse');
    }
  }, [focusedNoteId, markdownHtml, reflowBlocks]);

  // Scroll to heading ID from TOC
  useEffect(() => {
    if (!scrollToElementId || !articleRef.current) return;
    const target = articleRef.current.querySelector<HTMLElement>(`#${CSS.escape(scrollToElementId)}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToElementId]);

  const handleContainerClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    const mark = target.closest<HTMLElement>('mark.inkly-highlight[data-note-id]');
    if (mark) {
      e.stopPropagation();
      const noteId = mark.getAttribute('data-note-id');
      if (noteId) onFocusNote(noteId);
    }
  };

  if (mode === 'md') {
    return (
      <article
        ref={articleRef}
        onClick={handleContainerClick}
        className={`w-full inkly-prose ${fontClass}`}
        style={{
          maxWidth: `${columnWidthCh}ch`,
          fontSize: `${fontSize}px`,
          lineHeight,
          paddingLeft: `${marginPx}px`,
          paddingRight: `${marginPx}px`,
          paddingTop: '14px',
          paddingBottom: '64px',
        }}
        dangerouslySetInnerHTML={{ __html: markdownHtml }}
      />
    );
  }

  return (
    <article
      ref={articleRef}
      onClick={handleContainerClick}
      className={`w-full inkly-prose ${fontClass}`}
      style={{
        maxWidth: `${columnWidthCh}ch`,
        fontSize: `${fontSize}px`,
        lineHeight,
        paddingLeft: `${marginPx}px`,
        paddingRight: `${marginPx}px`,
        paddingTop: '14px',
        paddingBottom: '64px',
      }}
    >
      {hasBrokenUnicode && (
        <div
          data-no-tap="true"
          className="mb-5 p-3.5 rounded-xl border border-[var(--inkly-border)] bg-[var(--inkly-surface)] text-xs flex flex-wrap items-center justify-between gap-2 font-sans"
        >
          <div className="flex items-center gap-2 text-[var(--inkly-ink)]">
            <AlertTriangle className="w-4 h-4 text-[var(--inkly-accent)] shrink-0" />
            <span>
              Legacy font encoding detected on page {currentPage}. E-Paper Canvas displays original glyphs cleanly.
            </span>
          </div>
          {onSwitchToCanvas && (
            <button
              type="button"
              onClick={onSwitchToCanvas}
              className="px-3 py-1.5 rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)] font-medium shrink-0"
            >
              Switch to E-Paper Canvas
            </button>
          )}
        </div>
      )}

      {reflowBlocks.length === 0 ? (
        <div className="py-12 text-center space-y-3 opacity-80 font-sans">
          <p className="text-sm">
            No extractable text on page {currentPage} (likely a scanned page or cover artwork).
          </p>
          {onSwitchToCanvas && (
            <button
              type="button"
              onClick={onSwitchToCanvas}
              className="px-3.5 py-2 text-xs font-mono border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)]"
            >
              Switch to E-Paper Canvas View
            </button>
          )}
        </div>
      ) : (
        reflowBlocks.map((b, i) =>
          b.type === 'heading' ? <h2 key={i}>{b.text}</h2> : <p key={i}>{b.text}</p>
        )
      )}
    </article>
  );
}
