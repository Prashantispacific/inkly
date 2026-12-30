import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Note, ReaderFont, ReaderTheme } from '../../db/schema';
import { buildTextSelectionAnchorMeta } from '../../engines/docEngine';
import { renderEpubChapter, type ParsedEpubBook } from '../../engines/epubEngine';
import { clamp } from '../../utils/formatters';

interface EpubViewportProps {
  book: ParsedEpubBook;
  chapterIndex: number;
  notes: Note[];
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  fontSize: number;
  lineHeight: number;
  columnWidthCh: number;
  marginPx: number;
  layout: 'paginated' | 'scrolled';
  publisherStyles: boolean;
  initialSubPageRatio?: number;
  jumpFragment?: { id: string; nonce: number } | null;
  jumpSearch?: { query: string; occurrence: number; nonce: number } | null;
  focusedNoteId?: string | null;
  lockTouch: boolean;
  onChangeChapter: (nextChapterIndex: number, startAtEnd?: boolean) => void;
  onSubPageProgress?: (subPage: number, totalSubPages: number) => void;
  onTextSelected: (
    sel: {
      quote: string;
      prefix?: string;
      suffix?: string;
      occurrenceIndex: number;
    } | null
  ) => void;
  onFocusNote: (noteId: string) => void;
  onToggleChrome: () => void;
}

export function EpubViewport({
  book,
  chapterIndex,
  notes,
  theme,
  fontFamily,
  fontSize,
  lineHeight,
  columnWidthCh,
  marginPx,
  layout,
  publisherStyles,
  initialSubPageRatio = 0,
  jumpFragment,
  jumpSearch,
  focusedNoteId,
  lockTouch,
  onChangeChapter,
  onSubPageProgress,
  onTextSelected,
  onFocusNote,
  onToggleChrome,
}: EpubViewportProps) {
  const safeChapter = clamp(chapterIndex, 0, Math.max(0, book.spine.length - 1));
  const viewportBoxRef = useRef<HTMLDivElement | null>(null);
  const columnsRef = useRef<HTMLDivElement | null>(null);
  const scrollHostRef = useRef<HTMLDivElement | null>(null);

  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 680, h: 640 });
  const [subPage, setSubPage] = useState(0);
  const [totalSubPages, setTotalSubPages] = useState(1);

  const ratioRef = useRef(initialSubPageRatio);
  const pendingFragmentRef = useRef<string | null>(null);
  const justClearedSelectionRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const onSubPageProgressRef = useRef(onSubPageProgress);
  onSubPageProgressRef.current = onSubPageProgress;

  const rendered = useMemo(
    () =>
      renderEpubChapter(
        book,
        safeChapter,
        {
          theme,
          fontFamily,
          fontSize,
          lineHeight,
          columnWidthCh,
          marginPx,
        },
        notes,
        publisherStyles
      ),
    [book, safeChapter, theme, fontFamily, fontSize, lineHeight, columnWidthCh, marginPx, notes, publisherStyles]
  );

  // Measure available reading box cleanly
  useEffect(() => {
    const el = viewportBoxRef.current;
    if (!el) return;
    const measure = () => {
      setBoxSize({
        w: Math.max(260, el.clientWidth),
        h: Math.max(280, el.clientHeight),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const colGap = Math.max(24, marginPx * 2);
  const maxColPx = Math.min(boxSize.w - Math.max(32, marginPx * 2), columnWidthCh * (fontSize * 0.56));
  const pageWidth = Math.max(220, Math.floor(maxColPx));
  const pageHeight = Math.max(240, boxSize.h - 44);
  const stride = pageWidth + colGap;

  // Recalculate paginated sub-pages whenever content or typography changes
  useLayoutEffect(() => {
    if (layout !== 'paginated') {
      setSubPage(0);
      setTotalSubPages(1);
      onSubPageProgressRef.current?.(1, 1);
      return;
    }
    const el = columnsRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      const fullW = el.scrollWidth;
      const count = Math.max(1, Math.ceil((fullW + colGap - 4) / Math.max(1, stride)));
      setTotalSubPages(count);
      const nextSub = clamp(Math.round(ratioRef.current * Math.max(0, count - 1)), 0, count - 1);
      setSubPage(nextSub);
      onSubPageProgressRef.current?.(nextSub + 1, count);
    });
    return () => cancelAnimationFrame(raf);
  }, [layout, rendered.html, pageWidth, pageHeight, stride, colGap]);

  // Reset scroll/page position when chapter changes
  useEffect(() => {
    ratioRef.current = initialSubPageRatio;
    if (layout === 'scrolled' && scrollHostRef.current) {
      scrollHostRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [safeChapter, initialSubPageRatio, layout]);

  const goToSubPage = useCallback(
    (next: number) => {
      if (next < 0) {
        if (safeChapter > 0) onChangeChapter(safeChapter - 1, true);
        return;
      }
      if (next >= totalSubPages) {
        if (safeChapter < book.spine.length - 1) onChangeChapter(safeChapter + 1, false);
        return;
      }
      ratioRef.current = totalSubPages > 1 ? next / (totalSubPages - 1) : 0;
      setSubPage(next);
      onSubPageProgressRef.current?.(next + 1, totalSubPages);
    },
    [safeChapter, totalSubPages, book.spine.length, onChangeChapter]
  );

  // Jump to fragment ID inside chapter (supports cross-chapter jumps via pendingFragmentRef)
  useEffect(() => {
    const fragId = jumpFragment?.id || pendingFragmentRef.current;
    if (!fragId) return;
    const host = layout === 'paginated' ? columnsRef.current : scrollHostRef.current;
    if (!host) return;
    const target = host.querySelector<HTMLElement>(`#${CSS.escape(fragId)}`);
    if (!target) return;
    pendingFragmentRef.current = null;
    if (layout === 'paginated') {
      const idx = clamp(Math.floor(target.offsetLeft / Math.max(1, stride)), 0, totalSubPages - 1);
      goToSubPage(idx);
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [jumpFragment, rendered.html, layout, stride, totalSubPages, goToSubPage]);

  // Jump & pulse focused highlight
  useEffect(() => {
    if (!focusedNoteId) return;
    const host = layout === 'paginated' ? columnsRef.current : scrollHostRef.current;
    if (!host) return;
    const mark = host.querySelector<HTMLElement>(
      `mark.inkly-highlight[data-note-id="${CSS.escape(focusedNoteId)}"]`
    );
    if (!mark) return;
    if (layout === 'paginated') {
      const idx = clamp(Math.floor(mark.offsetLeft / Math.max(1, stride)), 0, totalSubPages - 1);
      goToSubPage(idx);
    } else {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    mark.classList.remove('inkly-pulse');
    void mark.offsetWidth;
    mark.classList.add('inkly-pulse');
  }, [focusedNoteId, rendered.html, layout, stride, totalSubPages, goToSubPage]);

  // Jump to search hit inside chapter
  useEffect(() => {
    if (!jumpSearch?.query) return;
    const host = layout === 'paginated' ? columnsRef.current : scrollHostRef.current;
    if (!host) return;
    const needle = jumpSearch.query.trim().toLowerCase();
    if (!needle) return;
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    let seen = 0;
    while (node) {
      const txt = node.textContent || '';
      const low = txt.toLowerCase();
      let from = 0;
      while (from < low.length) {
        const found = low.indexOf(needle, from);
        if (found === -1) break;
        if (seen === jumpSearch.occurrence) {
          const range = document.createRange();
          range.setStart(node, found);
          range.setEnd(node, found + needle.length);
          const parentEl = node.parentElement;
          if (layout === 'paginated' && parentEl) {
            const idx = clamp(Math.floor(parentEl.offsetLeft / Math.max(1, stride)), 0, totalSubPages - 1);
            goToSubPage(idx);
          } else if (parentEl) {
            parentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          return;
        }
        seen++;
        from = found + needle.length;
      }
      node = walker.nextNode();
    }
  }, [jumpSearch, layout, stride, totalSubPages, goToSubPage]);

  // Selection detection for EPUB highlights
  useEffect(() => {
    const readSelection = () => {
      const selObj = window.getSelection();
      const sel = selObj?.toString().trim() || '';
      const host = layout === 'paginated' ? columnsRef.current : scrollHostRef.current;
      const inEpub = host && selObj?.anchorNode && host.contains(selObj.anchorNode);
      if (sel.length >= 2 && inEpub) {
        const quote = sel.slice(0, 280);
        const meta = buildTextSelectionAnchorMeta(rendered.plainText, quote);
        onTextSelected({ quote, ...meta });
      } else {
        onTextSelected(null);
      }
    };

    let timer: number | null = null;
    const onSelChange = () => {
      if (timer !== null) clearTimeout(timer);
      timer = window.setTimeout(readSelection, 140);
    };
    const onMouseDown = () => {
      justClearedSelectionRef.current = Boolean(window.getSelection()?.toString().trim());
    };
    const onMouseUp = () => setTimeout(readSelection, 30);
    const onTouchEnd = () => setTimeout(readSelection, 120);

    document.addEventListener('selectionchange', onSelChange);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchend', onTouchEnd);
    return () => {
      if (timer !== null) clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelChange);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [layout, rendered.plainText, onTextSelected]);

  // Keyboard navigation in paginated mode
  useEffect(() => {
    if (layout !== 'paginated' || lockTouch) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'j') {
        e.preventDefault();
        goToSubPage(subPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'k') {
        e.preventDefault();
        goToSubPage(subPage - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [layout, lockTouch, subPage, goToSubPage]);

  const fontClass =
    fontFamily === 'serif' ? 'font-serif' : fontFamily === 'mono' ? 'font-mono' : 'font-sans';

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (justClearedSelectionRef.current) {
      justClearedSelectionRef.current = false;
      return;
    }
    if (window.getSelection()?.toString().trim()) return;

    const target = e.target as HTMLElement;
    const mark = target.closest<HTMLElement>('mark.inkly-highlight[data-note-id]');
    if (mark) {
      e.stopPropagation();
      const noteId = mark.getAttribute('data-note-id');
      if (noteId) onFocusNote(noteId);
      return;
    }

    const internalLink = target.closest<HTMLAnchorElement>('a[data-inkly-chapter]');
    if (internalLink) {
      e.preventDefault();
      e.stopPropagation();
      const chIdx = Number(internalLink.getAttribute('data-inkly-chapter'));
      const frag = internalLink.getAttribute('data-inkly-fragment') || '';
      if (!Number.isNaN(chIdx)) {
        if (chIdx === safeChapter && frag) {
          const host = layout === 'paginated' ? columnsRef.current : scrollHostRef.current;
          const fragEl = host?.querySelector<HTMLElement>(`#${CSS.escape(frag)}`);
          if (fragEl && layout === 'paginated') {
            goToSubPage(clamp(Math.floor(fragEl.offsetLeft / Math.max(1, stride)), 0, totalSubPages - 1));
          } else {
            fragEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } else {
          pendingFragmentRef.current = frag || null;
          onChangeChapter(chIdx, false);
        }
      }
      return;
    }

    if (target.closest('a, button, [data-no-tap="true"]') || lockTouch) return;

    const rect = viewportBoxRef.current?.getBoundingClientRect();
    const relX = rect ? (e.clientX - rect.left) / Math.max(1, rect.width) : 0.5;
    if (relX < 0.24) {
      if (layout === 'paginated') goToSubPage(subPage - 1);
      else scrollHostRef.current?.scrollBy({ top: -boxSize.h * 0.78, behavior: 'smooth' });
    } else if (relX > 0.76) {
      if (layout === 'paginated') goToSubPage(subPage + 1);
      else scrollHostRef.current?.scrollBy({ top: boxSize.h * 0.78, behavior: 'smooth' });
    } else {
      onToggleChrome();
    }
  };

  return (
    <div
      ref={viewportBoxRef}
      data-no-tap="true"
      onClick={handleSurfaceClick}
      onTouchStart={(e) => {
        if (layout === 'paginated' && !lockTouch && e.touches.length === 1) {
          touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
      }}
      onTouchEnd={(e) => {
        if (layout !== 'paginated' || lockTouch || !touchStartRef.current || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
        const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
        touchStartRef.current = null;
        if (Math.abs(dx) > 50 && Math.abs(dy) < 48) {
          goToSubPage(dx < 0 ? subPage + 1 : subPage - 1);
        }
      }}
      className="w-full h-full flex-1 flex flex-col items-center justify-center overflow-hidden select-text relative"
    >
      {rendered.publisherCss && <style>{rendered.publisherCss}</style>}

      {layout === 'paginated' ? (
        <div className="w-full h-full flex flex-col items-center justify-center px-3 sm:px-6 py-2">
          <div
            style={{ width: `${pageWidth + 4}px`, height: `${pageHeight}px` }}
            className="overflow-hidden relative px-[2px]"
          >
            <div
              ref={columnsRef}
              className={`inkly-prose inkly-epub-prose ${fontClass} transition-transform duration-200 ease-out`}
              style={{
                height: `${pageHeight}px`,
                columnWidth: `${pageWidth}px`,
                columnGap: `${colGap}px`,
                columnFill: 'auto',
                fontSize: `${fontSize}px`,
                lineHeight,
                transform: `translateX(-${subPage * stride}px)`,
              }}
              dangerouslySetInnerHTML={{ __html: rendered.html }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between w-full text-[10px] font-mono text-[var(--inkly-muted)] tabular-nums" style={{ maxWidth: `${pageWidth}px` }}>
            <span className="truncate">{rendered.chapterTitle}</span>
            <span className="shrink-0 ml-2">
              {subPage + 1} / {totalSubPages}
            </span>
          </div>
        </div>
      ) : (
        <div
          ref={scrollHostRef}
          className="w-full h-full overflow-y-auto flex flex-col items-center"
        >
          <article
            className={`w-full inkly-prose inkly-epub-prose ${fontClass}`}
            style={{
              maxWidth: `${columnWidthCh}ch`,
              fontSize: `${fontSize}px`,
              lineHeight,
              paddingLeft: `${marginPx}px`,
              paddingRight: `${marginPx}px`,
              paddingTop: '20px',
              paddingBottom: '48px',
            }}
          >
            <div className="mb-4 pb-2 border-b border-[var(--inkly-border)] flex items-center justify-between text-[11px] font-mono text-[var(--inkly-muted)]">
              <span className="truncate">{rendered.chapterTitle}</span>
              <span className="shrink-0 ml-2">
                Ch. {safeChapter + 1} / {book.spine.length}
              </span>
            </div>
            <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
            <div className="mt-10 pt-5 border-t border-[var(--inkly-border)] flex items-center justify-between gap-3 font-sans text-xs">
              <button
                type="button"
                disabled={safeChapter <= 0}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeChapter(safeChapter - 1, false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] disabled:opacity-35"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous Chapter
              </button>
              <button
                type="button"
                disabled={safeChapter >= book.spine.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeChapter(safeChapter + 1, false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)] hover:opacity-90 disabled:opacity-35"
              >
                Next Chapter
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
