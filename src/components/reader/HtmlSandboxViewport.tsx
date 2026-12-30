import { useEffect, useMemo, useRef } from 'react';
import type { Note, ReaderFont, ReaderTheme } from '../../db/schema';
import {
  buildInteractiveHtmlDoc,
  buildSandboxedHtmlDoc,
  buildTextSelectionAnchorMeta,
  buildThemeStyleCss,
  type DocTocEntry,
} from '../../engines/docEngine';
import { clamp } from '../../utils/formatters';

interface HtmlSandboxViewportProps {
  itemId: string;
  rawHtml: string;
  title: string;
  allowJs: boolean;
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
  scrollToSearch?: { query: string; occurrence: number; nonce: number } | null;
  lockTouch: boolean;
  onTocExtracted: (toc: DocTocEntry[]) => void;
  onScrollProgress: (pct: number) => void;
  onTextSelected: (sel: { quote: string; prefix?: string; suffix?: string; occurrenceIndex: number } | null) => void;
  onFocusNote: (noteId: string) => void;
  onToggleChrome: () => void;
  onForwardKey: (key: string) => void;
}

export function HtmlSandboxViewport({
  itemId,
  rawHtml,
  title,
  allowJs,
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
  scrollToSearch,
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

  const safeDoc = useMemo(() => {
    if (allowJs) return null;
    return buildSandboxedHtmlDoc(rawHtml, initialStyleRef.current, textNotes);
  }, [allowJs, rawHtml, textNotes]);

  const interactiveSrcDoc = useMemo(() => {
    if (!allowJs) return '';
    return buildInteractiveHtmlDoc(rawHtml);
  }, [allowJs, rawHtml]);

  const srcDoc = allowJs ? interactiveSrcDoc : safeDoc?.srcDoc ?? '';

  useEffect(() => {
    if (!allowJs && safeDoc) {
      onTocExtracted(safeDoc.toc);
    }
  }, [allowJs, safeDoc, onTocExtracted]);

  // Reset initial restoration flag when switching JS mode or item
  useEffect(() => {
    initialRestoredRef.current = false;
  }, [itemId, allowJs]);

  // Listen to bridge postMessages when in JS-enabled opaque-origin sandbox
  useEffect(() => {
    if (!allowJs) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as
        | { type?: string; toc?: DocTocEntry[]; pct?: number; selection?: { quote: string; prefix?: string; suffix?: string; occurrenceIndex: number } | null; key?: string }
        | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'inkly:toc' && Array.isArray(data.toc)) {
        onTocExtracted(data.toc);
      } else if (data.type === 'inkly:scroll' && typeof data.pct === 'number') {
        lastScrollPctRef.current = data.pct;
        onScrollProgress(clamp(data.pct, 0, 1));
      } else if (data.type === 'inkly:selection') {
        onTextSelected(data.selection ?? null);
      } else if (data.type === 'inkly:key' && typeof data.key === 'string') {
        onForwardKey(data.key);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [allowJs, onTocExtracted, onScrollProgress, onTextSelected, onForwardKey]);

  // Update live CSS variables inside Clean Reader iframe without reloading srcDoc (preserves scroll!)
  useEffect(() => {
    if (allowJs) return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const styleEl = doc.getElementById('inkly-theme-style');
    if (styleEl) {
      styleEl.textContent = buildThemeStyleCss(styleOpts);
    }
  }, [allowJs, styleOpts]);

  // Scroll & pulse focused highlight note
  useEffect(() => {
    if (!focusedNoteId || allowJs) return;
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
  }, [focusedNoteId, allowJs]);

  // Scroll to TOC heading inside iframe
  useEffect(() => {
    if (!scrollToElementId) return;
    if (allowJs) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'inkly:scrollToElement', id: scrollToElementId },
        '*'
      );
      return;
    }
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const target = doc.getElementById(scrollToElementId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToElementId, allowJs]);

  // Scroll to search hit inside iframe
  useEffect(() => {
    if (!scrollToSearch) return;
    if (allowJs) {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'inkly:scrollToSearch',
          query: scrollToSearch.query,
          occurrence: scrollToSearch.occurrence,
        },
        '*'
      );
      return;
    }
    const doc = iframeRef.current?.contentDocument;
    const win = iframeRef.current?.contentWindow;
    if (!doc || !win || !doc.body) return;
    const needle = scrollToSearch.query.trim().toLowerCase();
    if (!needle) return;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    let count = 0;
    while (node) {
      const txt = node.textContent || '';
      const low = txt.toLowerCase();
      let pos = 0;
      while (pos < low.length) {
        const found = low.indexOf(needle, pos);
        if (found === -1) break;
        if (count === scrollToSearch.occurrence) {
          const range = doc.createRange();
          range.setStart(node, found);
          range.setEnd(node, found + needle.length);
          const rect = range.getBoundingClientRect();
          win.scrollBy({ top: rect.top - (iframeRef.current?.clientHeight || 500) * 0.35, behavior: 'smooth' });
          const sel = win.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          return;
        }
        count++;
        pos = found + needle.length;
      }
      node = walker.nextNode();
    }
  }, [scrollToSearch, allowJs]);

  const handleLoad = () => {
    const frame = iframeRef.current;
    const win = frame?.contentWindow;
    if (!frame || !win) return;

    const targetPct = initialRestoredRef.current ? lastScrollPctRef.current : initialScrollProgress;
    initialRestoredRef.current = true;

    if (allowJs) {
      if (targetPct > 0.01) {
        requestAnimationFrame(() => {
          win.postMessage({ type: 'inkly:scrollToPct', pct: targetPct }, '*');
        });
      }
      return;
    }

    const doc = frame.contentDocument;
    if (!doc) return;

    // Ensure latest theme CSS applies immediately after srcDoc reload
    const styleEl = doc.getElementById('inkly-theme-style');
    if (styleEl) {
      styleEl.textContent = buildThemeStyleCss(latestStyleRef.current);
    }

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
      key={`${itemId}:${allowJs ? 'js' : 'safe'}`}
      ref={iframeRef}
      title={title}
      sandbox={
        allowJs
          ? 'allow-scripts allow-forms allow-popups allow-modals allow-downloads'
          : 'allow-same-origin'
      }
      srcDoc={srcDoc}
      onLoad={handleLoad}
      className="w-full h-full flex-1 border-0 bg-transparent"
    />
  );
}
