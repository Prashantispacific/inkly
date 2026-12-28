import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Lock,
  MapPin,
  Maximize2,
  MessageSquare,
  Minus,
  Plus,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  db,
  DEFAULT_READER_STATE,
  getOrCreateReaderState,
  updateReaderState,
  type CapturedPage,
  type LibraryItem,
  type Note,
  type ReaderState,
  type ReaderTheme,
} from '../../db/schema';
import {
  detectPdfProfile,
  detectRepeatingHeadersFooters,
  extractSmartReflowBlocks,
  loadPdfDocument,
  renderPdfPageCanvas,
  type ReflowBlock,
} from '../../engines/pdfEngine';
import { processCanvasPipeline } from '../../engines/epaperCanvas';
import { buildSandboxedHtmlDoc, renderSafeMarkdown } from '../../engines/docEngine';
import {
  createObjectUrlForUri,
  readBinaryArrayBuffer,
  readBinaryText,
} from '../../services/storageService';
import { useReaderLocks } from '../../hooks/useReaderLocks';
import { clamp, createId } from '../../utils/formatters';
import { NoteSheet, type PendingNoteAnchor } from '../notes/NoteSheet';
import { ReaderSettingsSheet } from './ReaderSettingsSheet';

interface ReaderShellProps {
  item: LibraryItem;
  notes: Note[];
  initialPage?: number;
  initialFocusNoteId?: string | null;
  onBack: () => void;
}

const THEME_SURFACE: Record<ReaderTheme, string> = {
  kindle: 'bg-[#F4F1EA] text-[#222222]',
  sepia: 'bg-[#EDE3D2] text-[#2B2318]',
  oled: 'bg-[#000000] text-[#E5E1D8]',
};

const THEME_CHROME: Record<ReaderTheme, string> = {
  kindle: 'bg-[#F4F1EA]/95 border-[#DDD7CB] text-[#222222]',
  sepia: 'bg-[#EDE3D2]/95 border-[#D7CBB6] text-[#2B2318]',
  oled: 'bg-[#0B0B0B]/95 border-[#262626] text-[#E5E1D8]',
};

export function ReaderShell({
  item,
  notes,
  initialPage,
  initialFocusNoteId,
  onBack,
}: ReaderShellProps) {
  const [readerState, setReaderState] = useState<ReaderState>({
    ...DEFAULT_READER_STATE,
    itemId: item.id,
  });
  const [chromeVisible, setChromeVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noteSheetOpen, setNoteSheetOpen] = useState(Boolean(initialFocusNoteId));
  const [pendingAnchor, setPendingAnchor] = useState<PendingNoteAnchor | null>(null);
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(initialFocusNoteId ?? null);
  const [pinDropMode, setPinDropMode] = useState(false);
  const [scrubberOpen, setScrubberOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Document-specific state
  const [currentPage, setCurrentPage] = useState<number>(
    Math.max(1, initialPage ?? item.lastUnit ?? 1)
  );
  const [totalPages, setTotalPages] = useState<number>(Math.max(1, item.totalUnits ?? 1));
  const [pageJumpOpen, setPageJumpOpen] = useState(false);
  const [pageJumpDraft, setPageJumpDraft] = useState('');
  const [loadingDoc, setLoadingDoc] = useState(true);
  const [renderingPage, setRenderingPage] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  // PDF state
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const [repeatingHeaders, setRepeatingHeaders] = useState<Set<string>>(new Set());
  const [reflowBlocks, setReflowBlocks] = useState<ReflowBlock[]>([]);
  const canvasHostRef = useRef<HTMLCanvasElement | null>(null);

  // Book-capture state
  const [capturedPages, setCapturedPages] = useState<CapturedPage[]>([]);

  // Markdown / HTML state
  const [docText, setDocText] = useState<string>('');
  const [scrollProgress, setScrollProgress] = useState<number>(item.progress || 0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Selection highlight pill
  const [selectedSnippet, setSelectedSnippet] = useState<string | null>(null);

  // Long-press spatial pin tracking (with jitter tolerance)
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pageSurfaceRef = useRef<HTMLDivElement | null>(null);

  // Swipe gesture tracking
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const { wakeActive } = useReaderLocks({
    keepAwake: readerState.keepAwake,
    lockOrientation: readerState.lockOrientation,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2000);
  }, []);

  // Load saved per-item ReaderState
  useEffect(() => {
    getOrCreateReaderState(item.id).then((st) => setReaderState(st));
  }, [item.id]);

  // Sync initialPage if jumped externally
  useEffect(() => {
    if (initialPage !== undefined && initialPage > 0) {
      setCurrentPage(initialPage);
    }
  }, [initialPage]);

  const patchState = useCallback(
    async (patch: Partial<ReaderState>) => {
      setReaderState((prev) => ({ ...prev, ...patch }));
      await updateReaderState(item.id, patch);
    },
    [item.id]
  );

  // Load primary document source
  useEffect(() => {
    let cancelled = false;
    setLoadingDoc(true);
    setDocError(null);

    const load = async () => {
      try {
        if (item.type === 'md' || item.type === 'html') {
          const text = await readBinaryText(item.fileUriOrUrl);
          if (cancelled) return;
          setDocText(text);
          setTotalPages(1);
          setLoadingDoc(false);
          return;
        }

        if (item.type === 'book-capture') {
          const rows = await db.capturedPages
            .where('itemId')
            .equals(item.id)
            .sortBy('orderIndex');
          if (cancelled) return;
          setCapturedPages(rows);
          setTotalPages(Math.max(1, rows.length));
          setLoadingDoc(false);
          return;
        }

        if (item.type === 'pdf') {
          const buffer = await readBinaryArrayBuffer(item.fileUriOrUrl);
          if (!buffer) throw new Error('PDF binary not found in local storage.');
          const pdf = await loadPdfDocument(buffer);
          if (cancelled) {
            pdf.destroy();
            return;
          }
          pdfDocRef.current = pdf;
          setTotalPages(pdf.numPages);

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

          const headers = await detectRepeatingHeadersFooters(pdf);
          if (!cancelled) setRepeatingHeaders(headers);
          setLoadingDoc(false);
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
      if (pdfDocRef.current) {
        pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.fileUriOrUrl, item.type]);

  // Render active page for PDF or Book Capture with AbortController cancellation
  useEffect(() => {
    if (loadingDoc) return;
    const abortController = new AbortController();

    const renderPage = async () => {
      setRenderingPage(true);
      try {
        if (item.type === 'pdf' && pdfDocRef.current) {
          const safePage = clamp(currentPage, 1, pdfDocRef.current.numPages);
          if (readerState.epaperMode === 'reflow') {
            const blocks = await extractSmartReflowBlocks(
              pdfDocRef.current,
              safePage,
              repeatingHeaders
            );
            if (!abortController.signal.aborted) {
              setReflowBlocks(blocks);
            }
            return;
          }

          const rawCanvas = await renderPdfPageCanvas(
            pdfDocRef.current,
            safePage,
            1500,
            abortController.signal
          );
          if (abortController.signal.aborted) return;

          const processed = processCanvasPipeline(rawCanvas, {
            theme: readerState.theme,
            contrast: readerState.contrast,
            epaperFilter: readerState.epaperFilter,
            autoCrop: readerState.autoCrop,
            splitSpread: readerState.splitSpread,
            spreadSide: readerState.spreadSide,
          });

          const host = canvasHostRef.current;
          if (host && !abortController.signal.aborted) {
            host.width = processed.width;
            host.height = processed.height;
            const ctx = host.getContext('2d');
            ctx?.drawImage(processed, 0, 0);
          }
        }

        if (item.type === 'book-capture' && capturedPages.length > 0) {
          const idx = clamp(currentPage - 1, 0, capturedPages.length - 1);
          const pageRow = capturedPages[idx];
          const url = await createObjectUrlForUri(pageRow.imageUri);
          if (!url || abortController.signal.aborted) {
            if (url) URL.revokeObjectURL(url);
            return;
          }

          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Failed to load captured page'));
            el.src = url;
          });
          URL.revokeObjectURL(url);
          if (abortController.signal.aborted) return;

          const raw = document.createElement('canvas');
          raw.width = img.naturalWidth;
          raw.height = img.naturalHeight;
          const rctx = raw.getContext('2d', { willReadFrequently: true });
          rctx?.drawImage(img, 0, 0);

          const processed = processCanvasPipeline(raw, {
            theme: readerState.theme,
            contrast: readerState.contrast,
            epaperFilter: readerState.epaperFilter,
            autoCrop: readerState.autoCrop,
            splitSpread: readerState.splitSpread,
            spreadSide: readerState.spreadSide,
          });

          const host = canvasHostRef.current;
          if (host && !abortController.signal.aborted) {
            host.width = processed.width;
            host.height = processed.height;
            const ctx = host.getContext('2d');
            ctx?.drawImage(processed, 0, 0);
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError' && (err as { name?: string })?.name !== 'RenderingCancelledException') {
          console.error('Page render error:', err);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setRenderingPage(false);
        }
      }
    };

    renderPage();

    return () => {
      abortController.abort();
    };
  }, [
    loadingDoc,
    item.type,
    currentPage,
    capturedPages,
    repeatingHeaders,
    readerState.epaperMode,
    readerState.theme,
    readerState.contrast,
    readerState.epaperFilter,
    readerState.autoCrop,
    readerState.splitSpread,
    readerState.spreadSide,
  ]);

  // Save reading progress whenever page/scroll changes
  useEffect(() => {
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
    } else if (item.type === 'md' || item.type === 'html') {
      db.items
        .update(item.id, {
          progress: clamp(scrollProgress, 0, 1),
          lastOpenedAt: Date.now(),
        })
        .catch(() => undefined);
    }
  }, [item.id, item.type, currentPage, totalPages, scrollProgress]);

  const turnPage = useCallback(
    (delta: number) => {
      if (item.type === 'md' || item.type === 'html') {
        window.scrollBy({ top: delta * window.innerHeight * 0.78, behavior: 'smooth' });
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
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setNoteSheetOpen(false);
        setPinDropMode(false);
        setScrubberOpen(false);
        setSelectedSnippet(null);
      } else if (!readerState.lockTouch && (e.key === 'ArrowRight' || e.key === 'j')) {
        turnPage(1);
      } else if (!readerState.lockTouch && (e.key === 'ArrowLeft' || e.key === 'k')) {
        turnPage(-1);
      } else if (e.key === 'n') {
        setPendingAnchor(null);
        setNoteSheetOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readerState.lockTouch, turnPage]);

  // Live selection detection for Highlight-to-Note across .md and Reflow PDF
  useEffect(() => {
    const checkSelection = () => {
      const sel = window.getSelection()?.toString().trim() || '';
      if (sel.length >= 2) {
        setSelectedSnippet(sel.slice(0, 280));
      } else {
        setSelectedSnippet(null);
      }
    };

    const onMouseUp = () => setTimeout(checkSelection, 30);
    const onTouchEnd = () => setTimeout(checkSelection, 120);

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchend', onTouchEnd);
    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  // Track window scroll for Markdown reading progress
  useEffect(() => {
    if (item.type !== 'md') return;
    const onScroll = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll > 20) {
        setScrollProgress(clamp(window.scrollY / maxScroll, 0, 1));
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [item.type]);

  // Quick Bookmark
  const dropQuickBookmark = async () => {
    const now = Date.now();
    const label =
      item.type === 'md' || item.type === 'html'
        ? `Bookmark · ${Math.round(scrollProgress * 100)}%`
        : `p. ${currentPage}`;
    await db.notes.put({
      id: createId('bm'),
      itemId: item.id,
      kind: 'bookmark',
      anchorType: 'page',
      anchorValue: currentPage,
      anchorMeta: { page: currentPage },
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
    item.type === 'html' ||
    (item.type === 'pdf' && readerState.epaperMode === 'reflow');

  const adjustSize = (delta: number) => {
    if (isCanvasMode) {
      const nextZoom = clamp(Number(((readerState.canvasZoom || 1) + delta * 0.15).toFixed(2)), 0.75, 2.0);
      patchState({ canvasZoom: nextZoom });
      showToast(`Zoom ${Math.round(nextZoom * 100)}%`);
    } else {
      const nextFont = clamp(readerState.fontSize + delta * 2, 12, 34);
      patchState({ fontSize: nextFont });
      showToast(`Text ${nextFont}px`);
    }
  };

  const placePinAtClientCoords = (clientX: number, clientY: number) => {
    const rect = pageSurfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = clamp((clientX - rect.left) / Math.max(1, rect.width), 0.03, 0.97);
    const ny = clamp((clientY - rect.top) / Math.max(1, rect.height), 0.03, 0.97);
    setPinDropMode(false);
    setPendingAnchor({
      kind: 'note',
      anchorType: 'pin',
      anchorValue: `${nx.toFixed(3)},${ny.toFixed(3)}`,
      anchorMeta: {
        page: currentPage,
        spreadSide: readerState.splitSpread ? readerState.spreadSide : undefined,
        x: nx,
        y: ny,
      },
      contextLabel: `Pin · p. ${currentPage}`,
    });
    setNoteSheetOpen(true);
  };

  // Spatial Pin Long-Press Handlers (with 12px finger/trackpad jitter tolerance)
  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isCanvasMode || readerState.lockTouch || pinDropMode) return;
    longPressTriggeredRef.current = false;
    const clientX = e.clientX;
    const clientY = e.clientY;
    longPressOriginRef.current = { x: clientX, y: clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      placePinAtClientCoords(clientX, clientY);
    }, 450);
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!longPressOriginRef.current || longPressTimerRef.current === null) return;
    const dist = Math.hypot(
      e.clientX - longPressOriginRef.current.x,
      e.clientY - longPressOriginRef.current.y
    );
    if (dist > 12) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
      longPressOriginRef.current = null;
    }
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  // Clean Edge Tap Zones + Pin Drop Click
  const handleReaderClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }

    const sel = window.getSelection()?.toString().trim();
    if (sel) return;

    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, textarea, select, [data-pin-dot="true"], [data-no-tap="true"]')) {
      return;
    }

    if (pinDropMode && isCanvasMode) {
      const surface = pageSurfaceRef.current;
      if (surface && surface.contains(target)) {
        placePinAtClientCoords(e.clientX, e.clientY);
        return;
      }
    }

    if (readerState.lockTouch) return;

    const w = window.innerWidth;
    const xRatio = e.clientX / Math.max(1, w);

    // Clean Left 24% / Right 24% page turns, Center 52% toggles chrome
    if (xRatio < 0.24) {
      turnPage(-1);
    } else if (xRatio > 0.76) {
      turnPage(1);
    } else {
      setChromeVisible((v) => !v);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (readerState.lockTouch || e.touches.length !== 1) return;
    swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (readerState.lockTouch || !swipeStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;

    if ((readerState.canvasZoom || 1) > 1.15) return;
    if (Math.abs(dx) > 55 && Math.abs(dy) < 42) {
      turnPage(dx < 0 ? 1 : -1);
    }
  };

  const markdownHtml = useMemo(() => {
    if (item.type !== 'md') return '';
    return renderSafeMarkdown(docText, notes);
  }, [item.type, docText, notes]);

  const sandboxHtml = useMemo(() => {
    if (item.type !== 'html') return '';
    return buildSandboxedHtmlDoc(docText, {
      theme: readerState.theme,
      fontFamily: readerState.fontFamily,
      fontSize: readerState.fontSize,
      lineHeight: readerState.lineHeight,
      columnWidthCh: readerState.columnWidthCh,
      marginPx: readerState.marginPx,
    });
  }, [
    item.type,
    docText,
    readerState.theme,
    readerState.fontFamily,
    readerState.fontSize,
    readerState.lineHeight,
    readerState.columnWidthCh,
    readerState.marginPx,
  ]);

  const pagePins = useMemo(() => {
    return notes.filter(
      (n) =>
        n.anchorType === 'pin' &&
        (n.anchorMeta?.page ?? 1) === currentPage &&
        (!readerState.splitSpread ||
          !n.anchorMeta?.spreadSide ||
          n.anchorMeta.spreadSide === readerState.spreadSide)
    );
  }, [notes, currentPage, readerState.splitSpread, readerState.spreadSide]);

  const currentPageHasNotes = useMemo(() => {
    return notes.some((n) => (n.anchorMeta?.page ?? Number(n.anchorValue)) === currentPage);
  }, [notes, currentPage]);

  const fontClass =
    readerState.fontFamily === 'serif'
      ? 'font-serif'
      : readerState.fontFamily === 'mono'
      ? 'font-mono'
      : 'font-sans';

  const pct =
    item.type === 'md' || item.type === 'html'
      ? Math.round(scrollProgress * 100)
      : Math.round((currentPage / Math.max(1, totalPages)) * 100);

  const zoom = readerState.canvasZoom || 1;
  const fitMode = readerState.fitMode || 'width';

  return (
    <div
      className={`min-h-screen transition-colors duration-200 ${THEME_SURFACE[readerState.theme]} ${
        readerState.theme === 'kindle' ? 'epaper-grain' : ''
      }`}
    >
      {/* Top Minimal Chrome */}
      {chromeVisible && (
        <header
          className={`fixed top-0 inset-x-0 z-30 border-b backdrop-blur px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2 ${
            THEME_CHROME[readerState.theme]
          }`}
        >
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-lg hover:bg-black/5 transition-colors shrink-0"
              title="Back to shelf"
              aria-label="Back to library"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-serif text-sm font-semibold truncate">{item.title}</h1>
              <p className="text-[11px] font-mono opacity-65 truncate">
                {item.type === 'pdf'
                  ? readerState.epaperMode === 'canvas'
                    ? 'E-Paper Canvas'
                    : 'Smart Reflow'
                  : item.type === 'book-capture'
                  ? 'Book Capture'
                  : 'Reflowable'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Quick Resize / Zoom Controls */}
            <div className="hidden sm:flex items-center border border-current/20 rounded-lg overflow-hidden mr-0.5">
              <button
                type="button"
                id="reader-size-down-btn"
                onClick={() => adjustSize(-1)}
                title={isCanvasMode ? 'Zoom out' : 'Smaller text'}
                className="px-2 py-1.5 text-xs font-mono hover:bg-black/5"
              >
                {isCanvasMode ? <Minus className="w-3.5 h-3.5" /> : 'A-'}
              </button>
              <span className="px-1.5 text-[11px] font-mono opacity-75 border-x border-current/15">
                {isCanvasMode ? `${Math.round(zoom * 100)}%` : `${readerState.fontSize}px`}
              </span>
              <button
                type="button"
                id="reader-size-up-btn"
                onClick={() => adjustSize(1)}
                title={isCanvasMode ? 'Zoom in' : 'Larger text'}
                className="px-2 py-1.5 text-xs font-mono hover:bg-black/5"
              >
                {isCanvasMode ? <Plus className="w-3.5 h-3.5" /> : 'A+'}
              </button>
            </div>

            {isCanvasMode && (
              <button
                type="button"
                onClick={() => patchState({ fitMode: fitMode === 'width' ? 'page' : 'width' })}
                title={fitMode === 'width' ? 'Fit whole page to screen' : 'Fit page to width'}
                className={`hidden md:inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-mono rounded-lg border border-current/20 ${
                  fitMode === 'width' ? 'bg-current/10' : 'hover:bg-black/5'
                }`}
              >
                <Maximize2 className="w-3 h-3" />
                {fitMode === 'width' ? 'Width' : 'Fit'}
              </button>
            )}

            {isCanvasMode && (
              <button
                type="button"
                id="reader-pin-mode-btn"
                onClick={() => setPinDropMode((v) => !v)}
                title="Drop spatial pin on page"
                className={`p-2 rounded-lg transition-colors ${
                  pinDropMode ? 'bg-[#222222] text-[#F4F1EA]' : 'hover:bg-black/5'
                }`}
              >
                <MapPin className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={dropQuickBookmark}
              title="Bookmark current page"
              className="p-2 rounded-lg hover:bg-black/5"
            >
              <Bookmark className="w-4 h-4" />
            </button>

            <button
              type="button"
              id="reader-notes-btn"
              onClick={() => {
                setPendingAnchor(null);
                setNoteSheetOpen(true);
              }}
              title="Notes & Export (N)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-current/20 hover:bg-black/5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              {notes.length}
            </button>

            <button
              type="button"
              onClick={() => patchState({ lockTouch: !readerState.lockTouch })}
              title={readerState.lockTouch ? 'Unlock touch' : 'Lock touch'}
              className={`hidden sm:inline-flex p-2 rounded-lg ${
                readerState.lockTouch ? 'bg-current/10' : 'hover:bg-black/5'
              }`}
            >
              {readerState.lockTouch ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
            </button>

            <button
              type="button"
              id="reader-settings-btn"
              onClick={() => setSettingsOpen(true)}
              title="Reader settings"
              className="p-2 rounded-lg hover:bg-black/5"
            >
              <Settings2 className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Pin Drop Guidance Banner */}
      {pinDropMode && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2 text-xs font-mono bg-[#222222] text-[#F4F1EA] rounded-full shadow-lg">
          <span>Tap anywhere on the page to place a pin</span>
          <button
            type="button"
            onClick={() => setPinDropMode(false)}
            className="underline opacity-80 hover:opacity-100"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Main Reading Canvas / Document Area */}
      <main
        onClick={handleReaderClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`min-h-screen ${chromeVisible ? 'pt-14' : 'pt-3'} pb-16 flex flex-col items-center select-text`}
      >
        {loadingDoc ? (
          <div className="my-auto text-sm font-mono opacity-65">Preparing e-paper surface...</div>
        ) : docError ? (
          <div className="my-auto max-w-md p-6 border border-red-800/30 rounded-xl text-center space-y-3">
            <p className="text-sm font-medium">{docError}</p>
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2 text-xs bg-[#222222] text-[#F4F1EA] rounded-lg"
            >
              Return to Library
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Quick Resize Strip when chrome visible */}
            {chromeVisible && (isCanvasMode || isReflowMode) && (
              <div
                data-no-tap="true"
                className="sm:hidden flex items-center justify-center gap-2 py-1.5 text-[11px] font-mono opacity-80"
              >
                <button
                  type="button"
                  onClick={() => adjustSize(-1)}
                  className="px-2.5 py-1 rounded border border-current/25"
                >
                  {isCanvasMode ? 'Zoom -' : 'A-'}
                </button>
                <span>{isCanvasMode ? `${Math.round(zoom * 100)}%` : `${readerState.fontSize}px`}</span>
                <button
                  type="button"
                  onClick={() => adjustSize(1)}
                  className="px-2.5 py-1 rounded border border-current/25"
                >
                  {isCanvasMode ? 'Zoom +' : 'A+'}
                </button>
              </div>
            )}

            {/* Markdown Viewer */}
            {item.type === 'md' && (
              <article
                className={`w-full inkly-prose ${fontClass}`}
                style={{
                  maxWidth: `${readerState.columnWidthCh}ch`,
                  fontSize: `${readerState.fontSize}px`,
                  lineHeight: readerState.lineHeight,
                  paddingLeft: `${readerState.marginPx}px`,
                  paddingRight: `${readerState.marginPx}px`,
                  paddingTop: '14px',
                  paddingBottom: '48px',
                }}
                dangerouslySetInnerHTML={{ __html: markdownHtml }}
              />
            )}

            {/* Sandboxed HTML Viewer (JS strictly disabled) */}
            {item.type === 'html' && (
              <iframe
                ref={iframeRef}
                title={item.title}
                sandbox="allow-same-origin"
                srcDoc={sandboxHtml}
                onLoad={() => {
                  const frame = iframeRef.current;
                  if (!frame?.contentDocument || !frame.contentWindow) return;
                  const readFrameSel = () => {
                    const sel = frame.contentWindow?.getSelection()?.toString().trim() || '';
                    if (sel.length >= 2) {
                      setSelectedSnippet(sel.slice(0, 280));
                    } else {
                      setSelectedSnippet(null);
                    }
                  };
                  frame.contentDocument.addEventListener('mouseup', () => setTimeout(readFrameSel, 30));
                  frame.contentDocument.addEventListener('touchend', () => setTimeout(readFrameSel, 120));
                  frame.contentWindow.addEventListener('scroll', () => {
                    const docEl = frame.contentDocument?.documentElement;
                    if (!docEl) return;
                    const max = docEl.scrollHeight - frame.clientHeight;
                    if (max > 10) {
                      setScrollProgress(clamp((frame.contentWindow?.scrollY || 0) / max, 0, 1));
                    }
                  });
                }}
                className="w-full flex-1 min-h-[calc(100vh-7.5rem)] border-0"
              />
            )}

            {/* PDF Smart Reflow Mode */}
            {item.type === 'pdf' && readerState.epaperMode === 'reflow' && (
              <article
                className={`w-full inkly-prose ${fontClass}`}
                style={{
                  maxWidth: `${readerState.columnWidthCh}ch`,
                  fontSize: `${readerState.fontSize}px`,
                  lineHeight: readerState.lineHeight,
                  paddingLeft: `${readerState.marginPx}px`,
                  paddingRight: `${readerState.marginPx}px`,
                  paddingTop: '14px',
                  paddingBottom: '48px',
                }}
              >
                {reflowBlocks.length === 0 ? (
                  <div className="py-12 text-center space-y-3 opacity-75">
                    <p className="text-sm">
                      No extractable text on page {currentPage} (likely a scanned page).
                    </p>
                    <button
                      type="button"
                      onClick={() => patchState({ epaperMode: 'canvas' })}
                      className="px-3.5 py-2 text-xs font-mono border border-current/30 rounded-lg"
                    >
                      Switch to E-Paper Canvas View
                    </button>
                  </div>
                ) : (
                  reflowBlocks.map((b, i) =>
                    b.type === 'heading' ? <h2 key={i}>{b.text}</h2> : <p key={i}>{b.text}</p>
                  )
                )}
              </article>
            )}

            {/* E-Paper Canvas View (Scanned PDFs & Physical Book Captures) */}
            {isCanvasMode && (
              <div className="w-full overflow-x-auto flex justify-center px-2 sm:px-4 py-1">
                <div
                  ref={pageSurfaceRef}
                  onPointerDown={handleSurfacePointerDown}
                  onPointerMove={handleSurfacePointerMove}
                  onPointerUp={cancelLongPress}
                  onPointerLeave={cancelLongPress}
                  style={
                    fitMode === 'width'
                      ? {
                          width: zoom <= 1 ? `min(100%, ${Math.round(920 * zoom)}px)` : `${Math.round(920 * zoom)}px`,
                        }
                      : undefined
                  }
                  className={`relative inline-block shadow-sm border border-current/15 rounded overflow-hidden select-none transition-opacity duration-150 ${
                    pinDropMode ? 'cursor-crosshair ring-2 ring-[#222222]' : ''
                  } ${renderingPage ? 'opacity-80' : 'opacity-100'}`}
                >
                  <canvas
                    ref={canvasHostRef}
                    className={
                      fitMode === 'width'
                        ? 'block w-full h-auto'
                        : 'block max-w-full max-h-[calc(100vh-8.5rem)] w-auto h-auto mx-auto'
                    }
                  />

                  {/* Spatial Pin Dots */}
                  {pagePins.map((pin) => {
                    const x = (pin.anchorMeta?.x ?? 0.5) * 100;
                    const y = (pin.anchorMeta?.y ?? 0.5) * 100;
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        data-pin-dot="true"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedNoteId(pin.id);
                          setPendingAnchor(null);
                          setNoteSheetOpen(true);
                        }}
                        style={{ left: `${x}%`, top: `${y}%` }}
                        title={pin.content}
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#222222] text-[#F4F1EA] border-2 border-[#F4F1EA] shadow-md flex items-center justify-center text-[11px] font-mono hover:scale-110 transition-transform"
                      >
                        •
                      </button>
                    );
                  })}

                  {/* Always-visible subtle bottom-right page note dot */}
                  <button
                    type="button"
                    data-pin-dot="true"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingAnchor(null);
                      setNoteSheetOpen(true);
                    }}
                    title="Page note"
                    className={`absolute bottom-3 right-3 w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                      currentPageHasNotes
                        ? 'bg-[#222222] text-[#F4F1EA] shadow'
                        : 'bg-current/15 text-current opacity-60 hover:opacity-100'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-current" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Floating Highlight-to-Note Pill */}
      {selectedSnippet && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40" data-no-tap="true">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPendingAnchor({
                kind: 'highlight',
                anchorType: 'text',
                anchorValue: selectedSnippet,
                anchorMeta: {
                  page: currentPage,
                  quote: selectedSnippet,
                },
                contextLabel: `“${selectedSnippet.slice(0, 32)}${
                  selectedSnippet.length > 32 ? '…' : ''
                }”`,
              });
              setNoteSheetOpen(true);
              setSelectedSnippet(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-full shadow-lg hover:bg-[#333333]"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Highlight & Anchor Note
          </button>
        </div>
      )}

      {/* Toast confirmation */}
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 text-xs font-mono bg-[#222222] text-[#F4F1EA] rounded-full shadow">
          {toast}
        </div>
      )}

      {/* Page Scrubber Popover */}
      {scrubberOpen && (item.type === 'pdf' || item.type === 'book-capture') && (
        <div
          data-no-tap="true"
          className={`fixed bottom-12 left-4 right-4 max-w-lg mx-auto z-40 border rounded-xl px-4 py-3 shadow-lg ${
            THEME_CHROME[readerState.theme]
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-mono mb-1.5">
            <span>Jump to page</span>
            <span>
              p. {currentPage} / {totalPages}
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={totalPages}
            value={currentPage}
            onChange={(e) => {
              setCurrentPage(parseInt(e.target.value, 10));
              window.scrollTo({ top: 0 });
            }}
            className="w-full accent-[#222222]"
          />
        </div>
      )}

      {/* Ultra-Thin Bottom Progress Strip */}
      <footer
        className={`fixed bottom-0 inset-x-0 z-30 border-t px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono transition-opacity duration-200 ${
          THEME_CHROME[readerState.theme]
        } ${chromeVisible ? 'opacity-100' : 'opacity-80'}`}
      >
        <div className="flex items-center gap-1.5">
          {(item.type === 'pdf' || item.type === 'book-capture') && (
            <>
              <button
                type="button"
                id="reader-prev-page-btn"
                disabled={currentPage <= 1 && (!readerState.splitSpread || readerState.spreadSide === 'left')}
                onClick={() => turnPage(-1)}
                className="p-1.5 rounded hover:bg-black/5 disabled:opacity-30"
                title="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {pageJumpOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = parseInt(pageJumpDraft, 10);
                    if (!Number.isNaN(parsed)) {
                      setCurrentPage(clamp(parsed, 1, totalPages));
                      window.scrollTo({ top: 0 });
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
                    className="w-12 px-1 py-0.5 text-center rounded border border-current/30 bg-transparent focus:outline-none"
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
                  title="Click to enter page number"
                  className="px-1.5 py-1 rounded hover:bg-black/5"
                >
                  p. {currentPage} / {totalPages}
                  {readerState.splitSpread ? ` (${readerState.spreadSide === 'left' ? 'L' : 'R'})` : ''}{' '}
                  · {pct}%
                </button>
              )}

              <button
                type="button"
                id="reader-next-page-btn"
                disabled={
                  currentPage >= totalPages &&
                  (!readerState.splitSpread || readerState.spreadSide === 'right')
                }
                onClick={() => turnPage(1)}
                className="p-1.5 rounded hover:bg-black/5 disabled:opacity-30"
                title="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              {totalPages > 3 && (
                <button
                  type="button"
                  onClick={() => setScrubberOpen((v) => !v)}
                  title="Page scrubber"
                  className={`p-1.5 rounded ${scrubberOpen ? 'bg-current/15' : 'hover:bg-black/5'}`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
          {(item.type === 'md' || item.type === 'html') && <span>{pct}% read</span>}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setPendingAnchor(null);
              setNoteSheetOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-black/5"
          >
            {currentPageHasNotes && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
            Notes
          </button>
          {!chromeVisible && (
            <button
              type="button"
              onClick={() => setChromeVisible(true)}
              className="underline opacity-80 px-1"
            >
              Menu
            </button>
          )}
        </div>
      </footer>

      <ReaderSettingsSheet
        isOpen={settingsOpen}
        itemType={item.type}
        state={readerState}
        wakeActive={wakeActive}
        onChange={patchState}
        onClose={() => setSettingsOpen(false)}
      />

      <NoteSheet
        isOpen={noteSheetOpen}
        item={item}
        notes={notes}
        currentPage={currentPage}
        pendingAnchor={pendingAnchor}
        focusedNoteId={focusedNoteId}
        isCanvasMode={isCanvasMode}
        onClearPending={() => setPendingAnchor(null)}
        onRequestDropPin={() => setPinDropMode(true)}
        onJumpToNote={(note) => {
          const targetPage =
            note.anchorMeta?.page ?? (note.anchorType === 'page' ? Number(note.anchorValue) : undefined);
          if (targetPage && !Number.isNaN(targetPage)) {
            setCurrentPage(clamp(targetPage, 1, totalPages));
            if (note.anchorMeta?.spreadSide) {
              patchState({ spreadSide: note.anchorMeta.spreadSide });
            }
            window.scrollTo({ top: 0 });
          }
          setFocusedNoteId(note.id);
        }}
        onClose={() => {
          setNoteSheetOpen(false);
          setFocusedNoteId(null);
        }}
      />
    </div>
  );
}
