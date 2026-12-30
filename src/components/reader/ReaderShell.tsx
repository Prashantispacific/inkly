import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  db,
  DEFAULT_READER_STATE,
  getOrCreateReaderState,
  updateReaderState,
  type CapturedPage,
  type HighlightColor,
  type LibraryItem,
  type Note,
  type ReaderState,
  type ReaderTheme,
} from '../../db/schema';
import {
  buildTextSelectionAnchorMeta,
  HIGHLIGHT_COLORS,
  renderSafeMarkdown,
  type DocTocEntry,
} from '../../engines/docEngine';
import { parseEpubArchive, type ParsedEpubBook } from '../../engines/epubEngine';
import { PdfPageCache } from '../../engines/pdfCache';
import {
  detectPdfProfile,
  detectRepeatingHeadersFooters,
  extractPdfOutline,
  extractSmartReflow,
  loadPdfDocument,
  type PdfTocEntry,
  type ReflowBlock,
} from '../../engines/pdfEngine';
import { useBackHandler } from '../../hooks/useBackHandler';
import { useReaderLocks } from '../../hooks/useReaderLocks';
import {
  readBinaryArrayBuffer,
  readBinaryText,
  saveCanvasCoverThumbnail,
  saveImageBlobCoverThumbnail,
} from '../../services/storageService';
import { clamp, createId } from '../../utils/formatters';
import { NoteSheet, type PendingNoteAnchor } from '../notes/NoteSheet';
import { EpubViewport } from './EpubViewport';
import { HtmlSandboxViewport } from './HtmlSandboxViewport';
import { PdfCanvasViewport } from './PdfCanvasViewport';
import { ReaderFooter } from './ReaderFooter';
import { ReaderHeader } from './ReaderHeader';
import { ReaderSettingsSheet } from './ReaderSettingsSheet';
import { ReaderTocSearchSheet } from './ReaderTocSearchSheet';
import { ReflowViewport } from './ReflowViewport';

interface ReaderShellProps {
  item: LibraryItem;
  notes: Note[];
  defaultTheme?: ReaderTheme;
  initialPage?: number;
  initialFocusNoteId?: string | null;
  miniPlayerActive?: boolean;
  onDeleteNote?: (note: Note) => Promise<void> | void;
  onBack: () => void;
}

interface TextSelectionDraft {
  quote: string;
  prefix?: string;
  suffix?: string;
  occurrenceIndex: number;
}

export function ReaderShell({
  item,
  notes,
  defaultTheme,
  initialPage,
  initialFocusNoteId,
  miniPlayerActive = false,
  onDeleteNote,
  onBack,
}: ReaderShellProps) {
  const [readerState, setReaderState] = useState<ReaderState>({
    ...DEFAULT_READER_STATE,
    ...(defaultTheme ? { theme: defaultTheme } : {}),
    itemId: item.id,
  });
  const dirtyKeysRef = useRef<Set<keyof ReaderState>>(new Set());
  const [chromeVisible, setChromeVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noteSheetOpen, setNoteSheetOpen] = useState(Boolean(initialFocusNoteId));
  const [tocSearchOpen, setTocSearchOpen] = useState(false);
  const [tocSearchTab, setTocSearchTab] = useState<'toc' | 'search'>('toc');
  const [pendingAnchor, setPendingAnchor] = useState<PendingNoteAnchor | null>(null);
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(initialFocusNoteId ?? null);
  const [scrollToElementId, setScrollToElementId] = useState<string | null>(null);
  const [docSearchJump, setDocSearchJump] = useState<{
    query: string;
    occurrence: number;
    nonce: number;
  } | null>(null);
  const [pinDropMode, setPinDropMode] = useState(false);
  const [highlightPenMode, setHighlightPenMode] = useState(false);
  const [activeHighlightColor, setActiveHighlightColor] = useState<HighlightColor>('amber');
  const [scrubberOpen, setScrubberOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const coverSavedRef = useRef(false);
  const docReadyForProgressRef = useRef(false);
  const justClearedSelectionRef = useRef(false);

  const [currentPage, setCurrentPage] = useState<number>(
    Math.max(1, initialPage ?? item.lastUnit ?? 1)
  );
  const [totalPages, setTotalPages] = useState<number>(Math.max(1, item.totalUnits ?? 1));
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [docError, setDocError] = useState<string | null>(null);

  // PDF state
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const pageCacheRef = useRef<PdfPageCache>(new PdfPageCache());
  const [pdfVersion, setPdfVersion] = useState(0);
  const [repeatingHeaders, setRepeatingHeaders] = useState<Set<string>>(new Set());
  const [pdfToc, setPdfToc] = useState<PdfTocEntry[]>([]);
  const [reflowBlocks, setReflowBlocks] = useState<ReflowBlock[]>([]);
  const [reflowBrokenUnicode, setReflowBrokenUnicode] = useState(false);

  // EPUB state
  const [epubBook, setEpubBook] = useState<ParsedEpubBook | null>(null);
  const [epubStartRatio, setEpubStartRatio] = useState(0);
  const [epubSubProgress, setEpubSubProgress] = useState<{ sub: number; total: number }>({
    sub: 1,
    total: 1,
  });
  const [epubJumpFragment, setEpubJumpFragment] = useState<{ id: string; nonce: number } | null>(
    null
  );
  const [epubJumpSearch, setEpubJumpSearch] = useState<{
    query: string;
    occurrence: number;
    nonce: number;
  } | null>(null);

  // Book capture state
  const [capturedPages, setCapturedPages] = useState<CapturedPage[]>([]);

  // Markdown / HTML state
  const [docText, setDocText] = useState<string>('');
  const [docToc, setDocToc] = useState<DocTocEntry[]>([]);
  const [scrollProgress, setScrollProgress] = useState<number>(item.progress || 0);
  const [selectedDraft, setSelectedDraft] = useState<TextSelectionDraft | null>(null);

  // Swipe & double-tap tracking
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const multiTouchSuppressUntilRef = useRef<number>(0);
  const centerTapTimerRef = useRef<number | null>(null);

  // Transient modes register on BackHandler stack with highest priority
  useBackHandler(pinDropMode, () => setPinDropMode(false), 300);
  useBackHandler(highlightPenMode, () => setHighlightPenMode(false), 300);
  useBackHandler(scrubberOpen, () => setScrubberOpen(false), 300);
  useBackHandler(
    Boolean(selectedDraft),
    () => {
      setSelectedDraft(null);
      window.getSelection()?.removeAllRanges();
    },
    300
  );

  const { wakeActive } = useReaderLocks({
    keepAwake: readerState.keepAwake,
    lockOrientation: readerState.lockOrientation,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
      if (centerTapTimerRef.current !== null) clearTimeout(centerTapTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-inkly-theme', readerState.theme);
  }, [readerState.theme]);

  useEffect(() => {
    let active = true;
    dirtyKeysRef.current.clear();
    getOrCreateReaderState(
      item.id,
      defaultTheme ? { theme: defaultTheme } : undefined
    ).then((st) => {
      if (!active) return;
      setReaderState((prev) => {
        if (dirtyKeysRef.current.size === 0) return st;
        const merged: ReaderState = { ...st };
        for (const k of dirtyKeysRef.current) {
          (merged as unknown as Record<string, unknown>)[k] = prev[k];
        }
        return merged;
      });
    });
    return () => {
      active = false;
    };
  }, [item.id, defaultTheme]);

  useEffect(() => {
    if (initialPage !== undefined && initialPage > 0) {
      setCurrentPage(initialPage);
    }
  }, [initialPage]);

  useEffect(() => {
    if (initialFocusNoteId) {
      setFocusedNoteId(initialFocusNoteId);
    }
  }, [initialFocusNoteId]);

  // Clear lingering text selection when switching page/chapter/book
  useEffect(() => {
    setSelectedDraft(null);
  }, [item.id, currentPage]);

  const patchState = useCallback(
    async (patch: Partial<ReaderState>) => {
      for (const k of Object.keys(patch) as Array<keyof ReaderState>) {
        dirtyKeysRef.current.add(k);
      }
      if (patch.theme) {
        document.documentElement.setAttribute('data-inkly-theme', patch.theme);
      }
      setReaderState((prev) => ({ ...prev, ...patch }));
      await updateReaderState(item.id, patch);
    },
    [item.id]
  );

  const cycleTheme = useCallback(() => {
    const order: ReaderTheme[] = ['kindle', 'sepia', 'oled'];
    const idx = order.indexOf(readerState.theme);
    const next = order[(idx + 1) % order.length];
    patchState({ theme: next });
    showToast(next === 'kindle' ? 'E-Paper' : next === 'sepia' ? 'Sepia' : 'OLED Night');
  }, [readerState.theme, patchState, showToast]);

  // Load primary document source
  useEffect(() => {
    let cancelled = false;
    let mountedEpub: ParsedEpubBook | null = null;
    setLoadingDoc(true);
    setDocError(null);
    setEpubBook(null);
    docReadyForProgressRef.current = false;
    coverSavedRef.current = Boolean(item.coverUri);
    pageCacheRef.current.clear();

    const load = async () => {
      try {
        if (item.type === 'md' || item.type === 'html') {
          const text = await readBinaryText(item.fileUriOrUrl);
          if (cancelled) return;
          if (!text && item.missingBinary) {
            throw new Error('Document file is missing. Use Relink File on the Library Shelf.');
          }
          setDocText(text);
          setTotalPages(1);
          setLoadingDoc(false);
          return;
        }

        if (item.type === 'epub') {
          const buffer = await readBinaryArrayBuffer(item.fileUriOrUrl);
          if (!buffer) {
            throw new Error('EPUB binary not found in local storage. Relink the file from the Shelf.');
          }
          const parsed = parseEpubArchive(buffer);
          if (cancelled) {
            parsed.dispose();
            return;
          }
          mountedEpub = parsed;
          setEpubBook(parsed);
          setTotalPages(parsed.spine.length);
          setCurrentPage((p) => clamp(p, 1, parsed.spine.length));
          setEpubStartRatio(0);

          if (parsed.coverBlob && !item.coverUri) {
            saveImageBlobCoverThumbnail(item.id, parsed.coverBlob, 320).then((coverUri) => {
              if (coverUri) db.items.update(item.id, { coverUri }).catch(() => undefined);
            });
          }
          if (item.totalUnits !== parsed.spine.length) {
            await db.items.update(item.id, { totalUnits: parsed.spine.length });
          }
          docReadyForProgressRef.current = true;
          setLoadingDoc(false);
          return;
        }

        if (item.type === 'book-capture') {
          const rows = await db.capturedPages
            .where('itemId')
            .equals(item.id)
            .sortBy('orderIndex');
          if (cancelled) return;
          if (rows.length === 0) {
            throw new Error('No captured pages found for this book.');
          }
          setCapturedPages(rows);
          setTotalPages(rows.length);
          setCurrentPage((p) => clamp(p, 1, rows.length));
          docReadyForProgressRef.current = true;
          setLoadingDoc(false);
          return;
        }

        if (item.type === 'pdf') {
          const buffer = await readBinaryArrayBuffer(item.fileUriOrUrl);
          if (!buffer) {
            throw new Error('PDF binary not found in local storage. Relink the file from the Shelf.');
          }
          const pdf = await loadPdfDocument(buffer);
          if (cancelled) {
            pdf.destroy();
            return;
          }
          pdfDocRef.current = pdf;
          setTotalPages(pdf.numPages);
          setCurrentPage((p) => clamp(p, 1, pdf.numPages));
          setPdfVersion((v) => v + 1);

          if (item.isScanned === undefined) {
            const profile = await detectPdfProfile(pdf);
            await db.items.update(item.id, {
              isScanned: profile.isScanned,
              totalUnits: pdf.numPages,
            });
            if (profile.preferCanvas) {
              await patchState({ epaperMode: 'canvas' });
            }
          } else if (item.totalUnits !== pdf.numPages) {
            await db.items.update(item.id, { totalUnits: pdf.numPages });
          }

          const [headers, outline] = await Promise.all([
            detectRepeatingHeadersFooters(pdf),
            extractPdfOutline(pdf),
          ]);
          if (!cancelled) {
            setRepeatingHeaders(headers);
            setPdfToc(outline);
            docReadyForProgressRef.current = true;
            setLoadingDoc(false);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setDocError(err instanceof Error ? err.message : 'Unable to open document.');
          setLoadingDoc(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
      pageCacheRef.current.clear();
      if (mountedEpub) {
        mountedEpub.dispose();
      }
      if (pdfDocRef.current) {
        pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.fileUriOrUrl, item.type]);

  // Extract Smart Reflow blocks when in PDF Reflow mode
  useEffect(() => {
    if (loadingDoc || item.type !== 'pdf' || readerState.epaperMode !== 'reflow' || !pdfDocRef.current) {
      return;
    }
    let cancelled = false;
    const safePage = clamp(currentPage, 1, pdfDocRef.current.numPages);
    const cached = pageCacheRef.current.getReflowPage(item.id, safePage);
    if (cached) {
      setReflowBlocks(cached.blocks);
      setReflowBrokenUnicode(cached.hasBrokenUnicode);
      return;
    }
    extractSmartReflow(pdfDocRef.current, safePage, repeatingHeaders).then((res) => {
      if (!cancelled) {
        pageCacheRef.current.setReflowPage(item.id, safePage, res);
        setReflowBlocks(res.blocks);
        setReflowBrokenUnicode(res.hasBrokenUnicode);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadingDoc, item.id, item.type, readerState.epaperMode, currentPage, repeatingHeaders, pdfVersion]);

  // Save reading progress once document is loaded
  useEffect(() => {
    if (loadingDoc || !docReadyForProgressRef.current) return;
    if (item.type === 'pdf' || item.type === 'book-capture') {
      const pct = totalPages > 0 ? clamp(currentPage / totalPages, 0, 1) : 0;
      db.items
        .update(item.id, {
          lastUnit: currentPage,
          totalUnits: totalPages,
          progress: pct,
          lastOpenedAt: Date.now(),
        })
        .catch(() => undefined);
    } else if (item.type === 'epub') {
      const chapterFrac =
        epubSubProgress.total > 1
          ? (epubSubProgress.sub - 1) / epubSubProgress.total
          : 0;
      const pct =
        totalPages > 0
          ? clamp((currentPage - 1 + Math.max(0.05, chapterFrac)) / totalPages, 0, 1)
          : 0;
      db.items
        .update(item.id, {
          lastUnit: currentPage,
          totalUnits: totalPages,
          progress: pct,
          lastOpenedAt: Date.now(),
        })
        .catch(() => undefined);
    } else if (item.type === 'md' || item.type === 'html') {
      db.items
        .update(item.id, {
          progress: clamp(scrollProgress, 0, 1),
          lastOpenedAt: Date.now(),
        })
        .catch(() => undefined);
    }
  }, [loadingDoc, item.id, item.type, currentPage, totalPages, scrollProgress, epubSubProgress]);

  const turnPage = useCallback(
    (delta: number) => {
      if (item.type === 'md' || item.type === 'html') {
        window.scrollBy({ top: delta * window.innerHeight * 0.78, behavior: 'smooth' });
        return;
      }

      if (item.type === 'epub') {
        setEpubStartRatio(0);
        setCurrentPage((p) => clamp(p + delta, 1, totalPages));
        return;
      }

      if (readerState.splitSpread) {
        if (delta > 0) {
          if (readerState.spreadSide === 'left') {
            patchState({ spreadSide: 'right' });
            window.scrollTo({ top: 0 });
            return;
          }
          if (currentPage < totalPages) {
            patchState({ spreadSide: 'left' });
            setCurrentPage((p) => p + 1);
            window.scrollTo({ top: 0 });
          }
        } else {
          if (readerState.spreadSide === 'right') {
            patchState({ spreadSide: 'left' });
            window.scrollTo({ top: 0 });
            return;
          }
          if (currentPage > 1) {
            patchState({ spreadSide: 'right' });
            setCurrentPage((p) => p - 1);
            window.scrollTo({ top: 0 });
          }
        }
        return;
      }

      setCurrentPage((p) => clamp(p + delta, 1, totalPages));
      window.scrollTo({ top: 0 });
    },
    [item.type, readerState.splitSpread, readerState.spreadSide, currentPage, totalPages, patchState]
  );

  // Desktop keyboard shortcuts
  const handleShortcutKey = useCallback(
    (key: string) => {
      if (key === 'Escape') {
        setSettingsOpen(false);
        setNoteSheetOpen(false);
        setTocSearchOpen(false);
        setPinDropMode(false);
        setHighlightPenMode(false);
        setScrubberOpen(false);
        setSelectedDraft(null);
      } else if (!readerState.lockTouch && item.type !== 'epub' && (key === 'ArrowRight' || key === 'j')) {
        turnPage(1);
      } else if (!readerState.lockTouch && item.type !== 'epub' && (key === 'ArrowLeft' || key === 'k')) {
        turnPage(-1);
      } else if (key === 'n') {
        setPendingAnchor(null);
        setNoteSheetOpen(true);
      }
    },
    [readerState.lockTouch, item.type, turnPage]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      handleShortcutKey(e.key);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleShortcutKey]);

  // Live selection detection for Markdown, PDF Smart Reflow, and PDF TextLayer
  useEffect(() => {
    if (item.type === 'epub' || item.type === 'html') return;
    const checkSelection = () => {
      const selObj = window.getSelection();
      const sel = selObj?.toString().trim() || '';
      const hostEl = selObj?.anchorNode?.parentElement?.closest('article, .inkly-pdf-textlayer');
      if (sel.length >= 2 && hostEl) {
        const quote = sel.slice(0, 280);
        const containerText = hostEl.textContent || '';
        const meta = buildTextSelectionAnchorMeta(containerText, quote);
        setSelectedDraft({ quote, ...meta });
      } else {
        setSelectedDraft(null);
      }
    };

    let selTimer: number | null = null;
    const onSelectionChange = () => {
      if (selTimer !== null) clearTimeout(selTimer);
      selTimer = window.setTimeout(checkSelection, 140);
    };
    const onMouseDown = () => {
      const existing = window.getSelection()?.toString().trim();
      justClearedSelectionRef.current = Boolean(existing && existing.length >= 2);
    };
    const onMouseUp = () => setTimeout(checkSelection, 30);
    const onTouchEnd = () => setTimeout(checkSelection, 120);

    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchend', onTouchEnd);
    return () => {
      if (selTimer !== null) clearTimeout(selTimer);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [item.type]);

  // Track window scroll for Markdown progress
  useEffect(() => {
    if (item.type !== 'md') return;
    const onScroll = () => {
      if (!docReadyForProgressRef.current) return;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 20) {
        setScrollProgress(clamp(window.scrollY / maxScroll, 0, 1));
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [item.type]);

  const currentChapterTitle =
    item.type === 'epub' && epubBook
      ? epubBook.spine[clamp(currentPage - 1, 0, epubBook.spine.length - 1)]?.title
      : undefined;

  const existingPageBookmark = useMemo(() => {
    return notes.find(
      (n) =>
        n.kind === 'bookmark' &&
        (item.type === 'epub'
          ? (n.anchorMeta?.chapterIndex ?? -1) === currentPage - 1
          : (n.anchorMeta?.page ?? Number(n.anchorValue)) === currentPage)
    );
  }, [notes, currentPage, item.type]);

  const toggleQuickBookmark = async () => {
    if (existingPageBookmark && (item.type === 'pdf' || item.type === 'book-capture' || item.type === 'epub')) {
      await db.notes.delete(existingPageBookmark.id);
      showToast(
        item.type === 'epub'
          ? `Removed bookmark Ch. ${currentPage}`
          : `Removed bookmark p. ${currentPage}`
      );
      return;
    }

    const now = Date.now();
    const label =
      item.type === 'md' || item.type === 'html'
        ? `Bookmark · ${Math.round(scrollProgress * 100)}%`
        : item.type === 'epub'
        ? `Ch. ${currentPage}${currentChapterTitle ? ` · ${currentChapterTitle.slice(0, 24)}` : ''}`
        : `p. ${currentPage}`;
    await db.notes.put({
      id: createId('bm'),
      itemId: item.id,
      kind: 'bookmark',
      anchorType: 'page',
      anchorValue: currentPage,
      anchorMeta: {
        page: currentPage,
        chapterIndex: item.type === 'epub' ? currentPage - 1 : undefined,
        chapterTitle: currentChapterTitle,
        scrollPercent: item.type === 'md' || item.type === 'html' ? scrollProgress : undefined,
      },
      contextLabel: label,
      content: `Bookmarked at ${label}`,
      createdAt: now,
      updatedAt: now,
    });
    showToast(`Bookmarked ${label}`);
  };

  const isCanvasMode =
    item.type === 'book-capture' || (item.type === 'pdf' && readerState.epaperMode === 'canvas');

  const isReflowMode =
    item.type === 'md' ||
    item.type === 'epub' ||
    (item.type === 'html' && !readerState.htmlAllowJs) ||
    (item.type === 'pdf' && readerState.epaperMode === 'reflow');

  const isViewportContained =
    item.type === 'html' || item.type === 'epub' || isCanvasMode;

  const adjustSize = (delta: number) => {
    if (isCanvasMode) {
      const nextZoom = clamp(
        Number(((readerState.canvasZoom || 1) + delta * 0.15).toFixed(2)),
        0.75,
        3.0
      );
      patchState({ canvasZoom: nextZoom });
      showToast(`Zoom ${Math.round(nextZoom * 100)}%`);
    } else {
      const nextFont = clamp(readerState.fontSize + delta * 2, 12, 34);
      patchState({ fontSize: nextFont });
      showToast(`Text ${nextFont}px`);
    }
  };

  const handleReaderClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (item.type === 'epub' || item.type === 'html') return;
    if (justClearedSelectionRef.current) {
      justClearedSelectionRef.current = false;
      return;
    }
    const sel = window.getSelection()?.toString().trim();
    if (sel) return;

    const target = e.target as HTMLElement;
    if (
      target.closest('button, a, input, textarea, select, [data-pin-dot="true"], [data-no-tap="true"], mark.inkly-highlight')
    ) {
      return;
    }

    if (readerState.lockTouch || pinDropMode) return;

    const scheduleChromeToggle = () => {
      if (e.detail >= 2) {
        if (centerTapTimerRef.current !== null) {
          clearTimeout(centerTapTimerRef.current);
          centerTapTimerRef.current = null;
        }
        return;
      }
      if (centerTapTimerRef.current !== null) {
        clearTimeout(centerTapTimerRef.current);
      }
      centerTapTimerRef.current = window.setTimeout(() => {
        centerTapTimerRef.current = null;
        setChromeVisible((v) => {
          if (v) setScrubberOpen(false);
          return !v;
        });
      }, 220);
    };

    if (isCanvasMode && (readerState.canvasZoom || 1) > 1.02) {
      scheduleChromeToggle();
      return;
    }

    const w = window.innerWidth;
    const xRatio = e.clientX / Math.max(1, w);
    if (xRatio < 0.24) {
      if (centerTapTimerRef.current !== null) {
        clearTimeout(centerTapTimerRef.current);
        centerTapTimerRef.current = null;
      }
      turnPage(-1);
    } else if (xRatio > 0.76) {
      if (centerTapTimerRef.current !== null) {
        clearTimeout(centerTapTimerRef.current);
        centerTapTimerRef.current = null;
      }
      turnPage(1);
    } else {
      scheduleChromeToggle();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (item.type === 'epub' || item.type === 'html') return;
    if (e.touches.length > 1) {
      swipeStartRef.current = null;
      multiTouchSuppressUntilRef.current = Date.now() + 350;
      return;
    }
    if (readerState.lockTouch || e.touches.length !== 1) return;
    swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length > 1) {
      swipeStartRef.current = null;
      multiTouchSuppressUntilRef.current = Date.now() + 350;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (item.type === 'epub' || item.type === 'html') return;
    if (Date.now() < multiTouchSuppressUntilRef.current) {
      swipeStartRef.current = null;
      return;
    }
    if (readerState.lockTouch || !swipeStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;

    if ((readerState.canvasZoom || 1) > 1.02) return;
    if (Math.abs(dx) > 55 && Math.abs(dy) < 42) {
      turnPage(dx < 0 ? 1 : -1);
    }
  };

  const markdownRendered = useMemo(() => {
    if (item.type !== 'md') return { html: '', toc: [] as DocTocEntry[] };
    return renderSafeMarkdown(docText, notes);
  }, [item.type, docText, notes]);

  const activeToc = item.type === 'md' ? markdownRendered.toc : docToc;

  const pagePins = useMemo(() => {
    return notes.filter(
      (n) =>
        n.anchorType === 'pin' &&
        !n.anchorMeta?.rect &&
        (n.anchorMeta?.page ?? 1) === currentPage &&
        (!readerState.splitSpread ||
          !n.anchorMeta?.spreadSide ||
          n.anchorMeta.spreadSide === readerState.spreadSide)
    );
  }, [notes, currentPage, readerState.splitSpread, readerState.spreadSide]);

  const pageReflowNotes = useMemo(() => {
    return notes.filter(
      (n) => n.anchorType === 'text' && (n.anchorMeta?.page ?? 1) === currentPage
    );
  }, [notes, currentPage]);

  const pageCanvasHighlights = useMemo(() => {
    return notes.filter(
      (n) =>
        (n.kind === 'highlight' || n.anchorType === 'text') &&
        (n.anchorMeta?.page ?? 1) === currentPage &&
        (!readerState.splitSpread ||
          !n.anchorMeta?.spreadSide ||
          n.anchorMeta.spreadSide === readerState.spreadSide)
    );
  }, [notes, currentPage, readerState.splitSpread, readerState.spreadSide]);

  const clearActiveTextSelection = useCallback(() => {
    setSelectedDraft(null);
    window.getSelection()?.removeAllRanges();
    const iframe = document.querySelector<HTMLIFrameElement>('iframe');
    try {
      iframe?.contentWindow?.getSelection()?.removeAllRanges();
    } catch {
      iframe?.contentWindow?.postMessage({ type: 'inkly:clearSelection' }, '*');
    }
  }, []);

  const saveQuickTextHighlight = useCallback(
    async (color: HighlightColor) => {
      if (!selectedDraft) return;
      setActiveHighlightColor(color);
      const now = Date.now();
      const label = `“${selectedDraft.quote.slice(0, 32)}${
        selectedDraft.quote.length > 32 ? '…' : ''
      }”`;
      await db.notes.put({
        id: createId('hl'),
        itemId: item.id,
        kind: 'highlight',
        anchorType: 'text',
        anchorValue: selectedDraft.quote,
        anchorMeta: {
          page: currentPage,
          chapterIndex: item.type === 'epub' ? currentPage - 1 : undefined,
          chapterTitle: currentChapterTitle,
          color,
          quote: selectedDraft.quote,
          prefix: selectedDraft.prefix,
          suffix: selectedDraft.suffix,
          occurrenceIndex: selectedDraft.occurrenceIndex,
          scrollPercent:
            item.type === 'md' || item.type === 'html' ? scrollProgress : undefined,
        },
        contextLabel: label,
        content: '',
        createdAt: now,
        updatedAt: now,
      });
      clearActiveTextSelection();
      showToast('Highlighted');
    },
    [
      selectedDraft,
      item.id,
      item.type,
      currentPage,
      currentChapterTitle,
      scrollProgress,
      clearActiveTextSelection,
      showToast,
    ]
  );

  const currentPrintedLabel =
    item.type === 'book-capture'
      ? capturedPages[currentPage - 1]?.printedPageLabel
      : undefined;

  const pct =
    item.type === 'md' || item.type === 'html'
      ? Math.round(scrollProgress * 100)
      : item.type === 'epub'
      ? Math.round(
          ((currentPage -
            1 +
            (epubSubProgress.total > 1 ? (epubSubProgress.sub - 1) / epubSubProgress.total : 0)) /
            Math.max(1, totalPages)) *
            100
        )
      : Math.round((currentPage / Math.max(1, totalPages)) * 100);

  const zoom = readerState.canvasZoom || 1;
  const fitMode = readerState.fitMode || 'width';

  const handleCoverGenerated = useCallback(
    async (canvas: HTMLCanvasElement) => {
      if (coverSavedRef.current || item.coverUri) return;
      coverSavedRef.current = true;
      const coverUri = await saveCanvasCoverThumbnail(item.id, canvas);
      if (coverUri) {
        await db.items.update(item.id, { coverUri }).catch(() => undefined);
      }
    },
    [item.id, item.coverUri]
  );

  const highlightPillBottom = miniPlayerActive
    ? 'bottom-28'
    : chromeVisible
    ? 'bottom-16'
    : 'bottom-6';

  const plainSearchText = useMemo(() => {
    if (item.type !== 'html') return docText;
    const doc = new DOMParser().parseFromString(docText, 'text/html');
    return doc.body.textContent || '';
  }, [item.type, docText]);

  const headerSubtitle =
    item.type === 'epub'
      ? currentChapterTitle
      : item.type === 'html'
      ? readerState.htmlAllowJs
        ? 'Interactive HTML · JS On'
        : 'Clean Reader · JS Off'
      : undefined;

  return (
    <div
      data-inkly-theme={readerState.theme}
      className={`${
        isViewportContained ? 'h-[100dvh] flex flex-col overflow-hidden' : 'min-h-[100dvh] flex flex-col'
      } bg-[var(--inkly-bg)] text-[var(--inkly-ink)] transition-colors duration-200 ${
        readerState.theme === 'kindle' ? 'epaper-grain' : ''
      }`}
    >
      <ReaderHeader
        title={item.title}
        subtitle={headerSubtitle}
        itemType={item.type}
        theme={readerState.theme}
        chromeVisible={chromeVisible}
        isCanvasMode={isCanvasMode}
        htmlAllowJs={readerState.htmlAllowJs}
        pdfMode={readerState.epaperMode}
        epubLayout={readerState.epubLayout}
        pinDropMode={pinDropMode}
        isBookmarked={Boolean(existingPageBookmark)}
        notesCount={notes.length}
        lockTouch={readerState.lockTouch}
        onBack={onBack}
        onTogglePinDrop={() => {
          setHighlightPenMode(false);
          setPinDropMode((v) => !v);
        }}
        onToggleBookmark={toggleQuickBookmark}
        onOpenNotes={() => {
          setPendingAnchor(null);
          setNoteSheetOpen(true);
        }}
        onOpenTocSearch={(tab) => {
          setTocSearchTab(tab);
          setTocSearchOpen(true);
        }}
        onToggleLockTouch={() => patchState({ lockTouch: !readerState.lockTouch })}
        onCycleTheme={cycleTheme}
        onToggleHtmlJs={() => {
          const next = !readerState.htmlAllowJs;
          patchState({ htmlAllowJs: next });
          showToast(next ? 'JavaScript On (Original HTML)' : 'Clean Reader (JS Off)');
        }}
        onTogglePdfMode={() => {
          const next = readerState.epaperMode === 'canvas' ? 'reflow' : 'canvas';
          patchState({ epaperMode: next });
          showToast(next === 'canvas' ? 'E-Paper Canvas' : 'Smart Reflow');
        }}
        onToggleEpubLayout={() => {
          const next = readerState.epubLayout === 'paginated' ? 'scrolled' : 'paginated';
          patchState({ epubLayout: next });
          showToast(next === 'paginated' ? 'Paginated Pages' : 'Continuous Scroll');
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Pin Drop Guidance Banner */}
      {pinDropMode && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2 text-xs font-mono bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-full shadow-lg">
          <span>Tap anywhere on the page to place a pin</span>
          <button
            type="button"
            onClick={() => setPinDropMode(false)}
            className="underline opacity-85 hover:opacity-100"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Highlighter Pen Mode Banner */}
      {highlightPenMode && isCanvasMode && (
        <div
          data-no-tap="true"
          className="fixed top-14 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2.5 px-3.5 py-1.5 text-xs font-mono bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-full shadow-lg"
        >
          <span className="hidden sm:inline">Drag to highlight</span>
          <div className="flex items-center gap-1.5">
            {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Select ${HIGHLIGHT_COLORS[c].label} highlighter`}
                onClick={() => setActiveHighlightColor(c)}
                style={{ backgroundColor: HIGHLIGHT_COLORS[c].swatch }}
                className={`w-4 h-4 rounded-full transition-transform ${
                  activeHighlightColor === c
                    ? 'ring-2 ring-offset-1 ring-[var(--inkly-ink)] scale-110'
                    : 'opacity-70 hover:opacity-100'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setHighlightPenMode(false)}
            className="px-2 py-0.5 rounded-full bg-[var(--inkly-ink)] text-[var(--inkly-bg)] text-[11px]"
          >
            Done
          </button>
        </div>
      )}

      {/* Main Reading Area */}
      <main
        onClick={handleReaderClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`${
          isViewportContained
            ? 'flex-1 min-h-0 w-full flex flex-col items-center overflow-hidden'
            : `flex-1 w-full flex flex-col items-center ${miniPlayerActive ? 'pb-24' : 'pb-10'}`
        } select-text`}
      >
        {loadingDoc ? (
          <div className="my-auto text-sm font-mono text-[var(--inkly-muted)]">
            Preparing e-paper surface...
          </div>
        ) : docError ? (
          <div className="my-auto max-w-md mx-4 p-6 border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] rounded-xl text-center space-y-3">
            <p className="text-sm font-medium">{docError}</p>
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2 text-xs bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg"
            >
              Return to Library
            </button>
          </div>
        ) : (
          <>
            {item.type === 'md' && (
              <ReflowViewport
                mode="md"
                markdownHtml={markdownRendered.html}
                pageNotes={notes}
                currentPage={1}
                fontFamily={readerState.fontFamily}
                fontSize={readerState.fontSize}
                lineHeight={readerState.lineHeight}
                columnWidthCh={readerState.columnWidthCh}
                marginPx={readerState.marginPx}
                initialScrollProgress={item.progress}
                focusedNoteId={focusedNoteId}
                scrollToElementId={scrollToElementId}
                scrollToSearch={docSearchJump}
                onFocusNote={(noteId) => {
                  setFocusedNoteId(noteId);
                  setPendingAnchor(null);
                  setNoteSheetOpen(true);
                }}
                onInitialScrollRestored={() => {
                  docReadyForProgressRef.current = true;
                }}
              />
            )}

            {item.type === 'html' && (
              <HtmlSandboxViewport
                itemId={item.id}
                rawHtml={docText}
                title={item.title}
                allowJs={readerState.htmlAllowJs ?? true}
                notes={notes}
                theme={readerState.theme}
                fontFamily={readerState.fontFamily}
                fontSize={readerState.fontSize}
                lineHeight={readerState.lineHeight}
                columnWidthCh={readerState.columnWidthCh}
                marginPx={readerState.marginPx}
                initialScrollProgress={item.progress}
                focusedNoteId={focusedNoteId}
                scrollToElementId={scrollToElementId}
                scrollToSearch={docSearchJump}
                lockTouch={readerState.lockTouch}
                onTocExtracted={setDocToc}
                onScrollProgress={(p) => {
                  docReadyForProgressRef.current = true;
                  setScrollProgress(p);
                }}
                onTextSelected={setSelectedDraft}
                onFocusNote={(noteId) => {
                  setFocusedNoteId(noteId);
                  setPendingAnchor(null);
                  setNoteSheetOpen(true);
                }}
                onToggleChrome={() => setChromeVisible((v) => !v)}
                onForwardKey={handleShortcutKey}
              />
            )}

            {item.type === 'epub' && epubBook && (
              <EpubViewport
                book={epubBook}
                chapterIndex={currentPage - 1}
                notes={notes}
                theme={readerState.theme}
                fontFamily={readerState.fontFamily}
                fontSize={readerState.fontSize}
                lineHeight={readerState.lineHeight}
                columnWidthCh={readerState.columnWidthCh}
                marginPx={readerState.marginPx}
                layout={readerState.epubLayout || 'paginated'}
                publisherStyles={readerState.epubPublisherStyles ?? false}
                initialSubPageRatio={epubStartRatio}
                jumpFragment={epubJumpFragment}
                jumpSearch={epubJumpSearch}
                focusedNoteId={focusedNoteId}
                lockTouch={readerState.lockTouch}
                onChangeChapter={(nextChIdx, startAtEnd) => {
                  setEpubStartRatio(startAtEnd ? 1 : 0);
                  setCurrentPage(clamp(nextChIdx + 1, 1, epubBook.spine.length));
                }}
                onSubPageProgress={(sub, total) =>
                  setEpubSubProgress((prev) =>
                    prev.sub === sub && prev.total === total ? prev : { sub, total }
                  )
                }
                onTextSelected={setSelectedDraft}
                onFocusNote={(noteId) => {
                  setFocusedNoteId(noteId);
                  setPendingAnchor(null);
                  setNoteSheetOpen(true);
                }}
                onToggleChrome={() => setChromeVisible((v) => !v)}
              />
            )}

            {item.type === 'pdf' && readerState.epaperMode === 'reflow' && (
              <ReflowViewport
                mode="pdf-reflow"
                reflowBlocks={reflowBlocks}
                hasBrokenUnicode={reflowBrokenUnicode}
                pageNotes={pageReflowNotes}
                currentPage={currentPage}
                totalPages={totalPages}
                fontFamily={readerState.fontFamily}
                fontSize={readerState.fontSize}
                lineHeight={readerState.lineHeight}
                columnWidthCh={readerState.columnWidthCh}
                marginPx={readerState.marginPx}
                focusedNoteId={focusedNoteId}
                onFocusNote={(noteId) => {
                  setFocusedNoteId(noteId);
                  setPendingAnchor(null);
                  setNoteSheetOpen(true);
                }}
                onTurnPage={turnPage}
                onSwitchToCanvas={() => patchState({ epaperMode: 'canvas' })}
              />
            )}

            {isCanvasMode && (
              <PdfCanvasViewport
                item={item}
                pdfDoc={pdfDocRef.current}
                capturedPages={capturedPages}
                pageCache={pageCacheRef.current}
                currentPage={currentPage}
                readerState={readerState}
                pinsForCurrentPage={pagePins}
                highlightsForCurrentPage={pageCanvasHighlights}
                pinDropMode={pinDropMode}
                highlightPenMode={highlightPenMode}
                activeHighlightColor={activeHighlightColor}
                onPlacePin={({ x, y, page, spreadSide }) => {
                  setPinDropMode(false);
                  setPendingAnchor({
                    kind: 'note',
                    anchorType: 'pin',
                    anchorValue: `${x.toFixed(3)},${y.toFixed(3)}`,
                    anchorMeta: {
                      page,
                      spreadSide,
                      x,
                      y,
                    },
                    contextLabel: `Pin · p. ${page}`,
                  });
                  setNoteSheetOpen(true);
                }}
                onClickPin={(noteId) => {
                  setFocusedNoteId(noteId);
                  setPendingAnchor(null);
                  setNoteSheetOpen(true);
                }}
                onCreateRectHighlight={async ({ rect, page, spreadSide }) => {
                  const now = Date.now();
                  await db.notes.put({
                    id: createId('hl'),
                    itemId: item.id,
                    kind: 'highlight',
                    anchorType: 'pin',
                    anchorValue: `${rect.x.toFixed(3)},${rect.y.toFixed(3)}`,
                    anchorMeta: {
                      page,
                      spreadSide,
                      x: rect.x,
                      y: rect.y,
                      rect,
                      color: activeHighlightColor,
                    },
                    contextLabel: `Highlight · p. ${page}`,
                    content: '',
                    createdAt: now,
                    updatedAt: now,
                  });
                  showToast('Highlighted');
                }}
                onClickHighlight={(noteId) => {
                  setFocusedNoteId(noteId);
                  setPendingAnchor(null);
                  setNoteSheetOpen(true);
                }}
                onChangeZoom={(nextZoom) => {
                  const clamped = clamp(nextZoom, 0.75, 3.0);
                  patchState({ canvasZoom: clamped });
                  showToast(`Zoom ${Math.round(clamped * 100)}%`);
                }}
                onWillDoubleTapZoom={() => {
                  if (centerTapTimerRef.current !== null) {
                    clearTimeout(centerTapTimerRef.current);
                    centerTapTimerRef.current = null;
                  }
                }}
                onCoverGenerated={handleCoverGenerated}
              />
            )}
          </>
        )}
      </main>

      {/* Floating Highlighter Bar (1-tap colors + Highlight & Anchor Note) */}
      {selectedDraft && (
        <div
          className={`fixed ${highlightPillBottom} left-1/2 -translate-x-1/2 z-40`}
          data-no-tap="true"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] shadow-xl">
            <div className="flex items-center gap-1.5 pr-1.5 border-r border-[var(--inkly-border)]">
              {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Highlight ${HIGHLIGHT_COLORS[c].label}`}
                  title={`Highlight ${HIGHLIGHT_COLORS[c].label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    saveQuickTextHighlight(c);
                  }}
                  style={{ backgroundColor: HIGHLIGHT_COLORS[c].swatch }}
                  className="w-5 h-5 rounded-full border border-black/15 hover:scale-110 transition-transform"
                />
              ))}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPendingAnchor({
                  kind: 'highlight',
                  anchorType: 'text',
                  anchorValue: selectedDraft.quote,
                  anchorMeta: {
                    page: currentPage,
                    chapterIndex: item.type === 'epub' ? currentPage - 1 : undefined,
                    chapterTitle: currentChapterTitle,
                    color: activeHighlightColor,
                    quote: selectedDraft.quote,
                    prefix: selectedDraft.prefix,
                    suffix: selectedDraft.suffix,
                    occurrenceIndex: selectedDraft.occurrenceIndex,
                    scrollPercent:
                      item.type === 'md' || item.type === 'html' ? scrollProgress : undefined,
                  },
                  contextLabel: `“${selectedDraft.quote.slice(0, 32)}${
                    selectedDraft.quote.length > 32 ? '…' : ''
                  }”`,
                });
                setNoteSheetOpen(true);
                clearActiveTextSelection();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-full hover:opacity-90 whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3 text-[var(--inkly-accent)]" />
              Highlight & Anchor Note
            </button>
          </div>
        </div>
      )}

      {/* Toast confirmation */}
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 text-xs font-mono bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-full shadow-lg pointer-events-none">
          {toast}
        </div>
      )}

      {/* Mobile Page Scrubber Popover */}
      {scrubberOpen && (item.type === 'pdf' || item.type === 'book-capture' || item.type === 'epub') && (
        <div
          data-no-tap="true"
          className={`fixed ${
            miniPlayerActive ? 'bottom-28' : 'bottom-14'
          } left-4 right-4 max-w-lg mx-auto z-40 border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] rounded-xl px-4 py-3 shadow-lg`}
        >
          <div className="flex items-center justify-between text-[11px] font-mono mb-1.5">
            <span className="truncate">{currentChapterTitle || 'Jump to page'}</span>
            <span className="tabular-nums shrink-0 ml-2">
              {item.type === 'epub' ? 'Ch.' : 'p.'} {currentPage} / {totalPages}
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={totalPages}
            value={currentPage}
            onChange={(e) => {
              setEpubStartRatio(0);
              setCurrentPage(parseInt(e.target.value, 10));
              window.scrollTo({ top: 0 });
            }}
            className="w-full accent-[var(--inkly-ink)]"
          />
        </div>
      )}

      <ReaderFooter
        itemType={item.type}
        currentPage={currentPage}
        totalPages={totalPages}
        printedPageLabel={currentPrintedLabel}
        chapterTitle={currentChapterTitle}
        pct={pct}
        isCanvasMode={isCanvasMode}
        isReflowMode={isReflowMode}
        isInteractiveHtml={item.type === 'html' && (readerState.htmlAllowJs ?? true)}
        zoom={zoom}
        fontSize={readerState.fontSize}
        fitMode={fitMode}
        splitSpread={readerState.splitSpread}
        spreadSide={readerState.spreadSide}
        chromeVisible={chromeVisible}
        scrubberOpen={scrubberOpen}
        highlightPenMode={highlightPenMode}
        onTurnPage={turnPage}
        onJumpToPage={(page) => {
          setEpubStartRatio(0);
          setCurrentPage(page);
          window.scrollTo({ top: 0 });
        }}
        onAdjustSize={adjustSize}
        onResetZoom={() => {
          patchState({ canvasZoom: 1.0 });
          showToast('Zoom 100%');
        }}
        onToggleFit={() => patchState({ fitMode: fitMode === 'width' ? 'page' : 'width' })}
        onToggleSpreadSide={() =>
          patchState({ spreadSide: readerState.spreadSide === 'left' ? 'right' : 'left' })
        }
        onToggleScrubber={() => setScrubberOpen((v) => !v)}
        onToggleHighlightPen={() => {
          setPinDropMode(false);
          setHighlightPenMode((v) => !v);
        }}
        onShowChrome={() => setChromeVisible(true)}
        onHideChrome={() => {
          setScrubberOpen(false);
          setChromeVisible(false);
        }}
      />

      <ReaderSettingsSheet
        isOpen={settingsOpen}
        itemType={item.type}
        state={readerState}
        wakeActive={wakeActive}
        onChange={patchState}
        onClose={() => setSettingsOpen(false)}
      />

      <ReaderTocSearchSheet
        isOpen={tocSearchOpen}
        initialTab={tocSearchTab}
        itemType={item.type}
        pdfDoc={pdfDocRef.current}
        pdfToc={pdfToc}
        epubBook={epubBook}
        epubToc={epubBook?.toc ?? []}
        docToc={activeToc}
        plainSearchText={plainSearchText}
        onJumpToPage={(page) => {
          setCurrentPage(clamp(page, 1, totalPages));
          window.scrollTo({ top: 0 });
        }}
        onJumpToEpubTarget={(chapterIdx, fragmentId) => {
          setEpubStartRatio(0);
          setCurrentPage(clamp(chapterIdx + 1, 1, totalPages));
          if (fragmentId) {
            setEpubJumpFragment({ id: fragmentId, nonce: Date.now() });
          }
        }}
        onJumpToEpubSearch={(chapterIdx, q, matchInChapter) => {
          setEpubStartRatio(0);
          setCurrentPage(clamp(chapterIdx + 1, 1, totalPages));
          setEpubJumpSearch({ query: q, occurrence: matchInChapter, nonce: Date.now() });
        }}
        onJumpToElementId={(id) => {
          setScrollToElementId(null);
          requestAnimationFrame(() => setScrollToElementId(id));
        }}
        onJumpToDocSearch={(q, occ) => {
          setDocSearchJump({ query: q, occurrence: occ, nonce: Date.now() });
        }}
        onClose={() => setTocSearchOpen(false)}
      />

      <NoteSheet
        isOpen={noteSheetOpen}
        item={item}
        notes={notes}
        currentPage={currentPage}
        chapterTitle={currentChapterTitle}
        pendingAnchor={pendingAnchor}
        focusedNoteId={focusedNoteId}
        isCanvasMode={isCanvasMode}
        onClearPending={() => setPendingAnchor(null)}
        onRequestDropPin={() => setPinDropMode(true)}
        onJumpToNote={(note) => {
          if (item.type === 'epub') {
            const targetCh =
              note.anchorMeta?.chapterIndex !== undefined
                ? note.anchorMeta.chapterIndex + 1
                : Number(note.anchorValue) || 1;
            setEpubStartRatio(0);
            setCurrentPage(clamp(targetCh, 1, totalPages));
          } else {
            const targetPage =
              note.anchorMeta?.page ??
              (note.anchorType === 'page' ? Number(note.anchorValue) : undefined);
            if (
              targetPage &&
              !Number.isNaN(targetPage) &&
              (item.type === 'pdf' || item.type === 'book-capture')
            ) {
              setCurrentPage(clamp(targetPage, 1, totalPages));
              if (note.anchorMeta?.spreadSide) {
                patchState({ spreadSide: note.anchorMeta.spreadSide });
              }
              window.scrollTo({ top: 0 });
            } else if (
              (item.type === 'md' || item.type === 'html') &&
              note.anchorMeta?.scrollPercent !== undefined &&
              note.anchorType === 'page'
            ) {
              const max = document.documentElement.scrollHeight - window.innerHeight;
              if (max > 10) {
                window.scrollTo({
                  top: Math.round(note.anchorMeta.scrollPercent * max),
                  behavior: 'smooth',
                });
              }
            }
          }
          setFocusedNoteId(null);
          requestAnimationFrame(() => setFocusedNoteId(note.id));
        }}
        onDeleteNote={onDeleteNote}
        onClose={() => {
          setNoteSheetOpen(false);
          setFocusedNoteId(null);
        }}
      />
    </div>
  );
}
