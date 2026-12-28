import { useEffect, useMemo, useRef } from 'react';
import type { Note, ReaderFont, ReaderTheme } from '../../db/schema';
import {
  buildSandboxedHtmlDoc,
  buildTextSelectionAnchorMeta,
  buildThemeStyleCss,
  type DocTocEntry,
} from '../../engines/docEngine';
import { clamp } from '../../utils/formatters';

interface HtmlSandboxViewportProps {
  rawHtml: string;
  title: string;
  notes: Note[];
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  fontSize: number;
  lineHeight: number;
  columnWidthCh: number;
  marginPx: number;
  initialScrollProgress?: number;
  focusedNoteId?: string | null;
  scrollToElementId?: string | null;
  lockTouch: boolean;
  onTocExtracted: (toc: DocTocEntry[]) => void;
  onScrollProgress: (pct: number) => void;
  onTextSelected: (sel: { quote: string; prefix?: string; suffix?: string; occurrenceIndex: number } | null) => void;
  onFocusNote: (noteId: string) => void;
  onToggleChrome: () => void;
  onForwardKey: (key: string) => void;
}

export function HtmlSandboxViewport({
  rawHtml,
  title,
  notes,
  theme,
  fontFamily,
  fontSize,
  lineHeight,
  columnWidthCh,
  marginPx,
  initialScrollProgress = 0,
  focusedNoteId,
  scrollToElementId,
  lockTouch,
  onTocExtracted,
  onScrollProgress,
  onTextSelected,
  onFocusNote,
  onToggleChrome,
  onForwardKey,
}: HtmlSandboxViewportProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastScrollPctRef = useRef<number>(initialScrollProgress);
  const initialRestoredRef = useRef(false);
  const justClearedSelectionRef = useRef(false);

  const styleOpts = useMemo(
    () => ({
      theme,
      fontFamily,
      fontSize,
      lineHeight,
      columnWidthCh,
      marginPx,
    }),
    [theme, fontFamily, fontSize, lineHeight, columnWidthCh, marginPx]
  );

  const initialStyleRef = useRef(styleOpts);
  const latestStyleRef = useRef(styleOpts);
  latestStyleRef.current = styleOpts;

  const textNotes = useMemo(
    () => notes.filter((n) => n.anchorType === 'text'),
    [notes]
  );

  // Only rebuild srcDoc when rawHtml or text highlights change — NOT on font/theme changes
  const { srcDoc, toc } = useMemo(
    () => buildSandboxedHtmlDoc(rawHtml, initialStyleRef.current, textNotes),
    [rawHtml, textNotes]
  );

  useEffect(() => {
    onTocExtracted(toc);
  }, [toc, onTocExtracted]);

  // Update live CSS variables inside the loaded iframe without reloading srcDoc (preserves scroll!)
  useEffect(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const styleEl = doc.getElementById('inkly-theme-style');
    if (styleEl) {
      styleEl.textContent = buildThemeStyleCss(styleOpts);
    }
  }, [styleOpts]);

  // Scroll & pulse focused highlight note
  useEffect(() => {
    if (!focusedNoteId) return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const mark = doc.querySelector<HTMLElement>(
      `mark.inkly-highlight[data-note-id="${CSS.escape(focusedNoteId)}"]`
    );
    if (mark) {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      mark.classList.remove('inkly-pulse');
      void mark.offsetWidth;
      mark.classList.add('inkly-pulse');
    }
  }, [focusedNoteId]);

  // Scroll to TOC heading inside iframe
  useEffect(() => {
    if (!scrollToElementId) return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const target = doc.getElementById(scrollToElementId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToElementId]);

  const handleLoad = () => {
    const frame = iframeRef.current;
    const doc = frame?.contentDocument;
    const win = frame?.contentWindow;
    if (!frame || !doc || !win) return;

    // Ensure latest theme CSS applies immediately after srcDoc reload
    const styleEl = doc.getElementById('inkly-theme-style');
    if (styleEl) {
      styleEl.textContent = buildThemeStyleCss(latestStyleRef.current);
    }

    // Restore scroll position or jump straight to focused highlight mark
    const targetPct = initialRestoredRef.current ? lastScrollPctRef.current : initialScrollProgress;
    initialRestoredRef.current = true;
    const focusedMark = focusedNoteId
      ? doc.querySelector<HTMLElement>(
          `mark.inkly-highlight[data-note-id="${CSS.escape(focusedNoteId)}"]`
        )
      : null;
    if (focusedMark) {
      requestAnimationFrame(() => {
        focusedMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
        focusedMark.classList.add('inkly-pulse');
      });
    } else if (targetPct > 0.01) {
      requestAnimationFrame(() => {
        const docEl = doc.documentElement;
        const max = docEl.scrollHeight - frame.clientHeight;
        if (max > 10) {
          win.scrollTo({ top: Math.round(targetPct * max), behavior: 'auto' });
        }
      });
    }

    const readFrameSelection = () => {
      const sel = win.getSelection()?.toString().trim() || '';
      if (sel.length >= 2) {
        const quote = sel.slice(0, 280);
        const fullText = doc.body.textContent || '';
        const meta = buildTextSelectionAnchorMeta(fullText, quote);
        onTextSelected({ quote, ...meta });
      } else {
        onTextSelected(null);
      }
    };

    let selectionTimer: number | null = null;
    doc.addEventListener('selectionchange', () => {
      if (selectionTimer !== null) clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(readFrameSelection, 140);
    });
    doc.addEventListener('mousedown', () => {
      const existing = win.getSelection()?.toString().trim();
      justClearedSelectionRef.current = Boolean(existing && existing.length >= 2);
    });
    doc.addEventListener('mouseup', () => setTimeout(readFrameSelection, 30));
    doc.addEventListener('touchend', () => setTimeout(readFrameSelection, 120));

    doc.addEventListener('click', (ev) => {
      if (justClearedSelectionRef.current) {
        justClearedSelectionRef.current = false;
        return;
      }
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const mark = target.closest<HTMLElement>('mark.inkly-highlight[data-note-id]');
      if (mark) {
        const noteId = mark.getAttribute('data-note-id');
        if (noteId) onFocusNote(noteId);
        return;
      }
      if (target.closest('a, button')) return;
      const sel = win.getSelection()?.toString().trim();
      if (sel || lockTouch) return;

      const xRatio = ev.clientX / Math.max(1, frame.clientWidth);
      if (xRatio < 0.24) {
        win.scrollBy({ top: -frame.clientHeight * 0.78, behavior: 'smooth' });
      } else if (xRatio > 0.76) {
        win.scrollBy({ top: frame.clientHeight * 0.78, behavior: 'smooth' });
      } else {
        onToggleChrome();
      }
    });

    doc.addEventListener('keydown', (ev) => {
      if (['ArrowLeft', 'ArrowRight', 'j', 'k', 'n', 'Escape'].includes(ev.key)) {
        if (ev.key === 'ArrowRight' || ev.key === 'j') {
          if (!lockTouch) win.scrollBy({ top: frame.clientHeight * 0.78, behavior: 'smooth' });
        } else if (ev.key === 'ArrowLeft' || ev.key === 'k') {
          if (!lockTouch) win.scrollBy({ top: -frame.clientHeight * 0.78, behavior: 'smooth' });
        } else {
          onForwardKey(ev.key);
        }
      }
    });

    win.addEventListener(
      'scroll',
      () => {
        const docEl = doc.documentElement;
        if (!docEl) return;
        const max = docEl.scrollHeight - frame.clientHeight;
        if (max > 10) {
          const pct = clamp(win.scrollY / max, 0, 1);
          lastScrollPctRef.current = pct;
          onScrollProgress(pct);
        }
      },
      { passive: true }
    );
  };

  return (
    <iframe
      ref={iframeRef}
      title={title}
      sandbox="allow-same-origin"
      srcDoc={srcDoc}
      onLoad={handleLoad}
      className="w-full flex-1 min-h-[calc(100vh-6.5rem)] border-0"
    />
  );
}
