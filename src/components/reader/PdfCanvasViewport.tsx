import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { CapturedPage, HighlightColor, LibraryItem, Note, ReaderState } from '../../db/schema';
import { applyHighlightsToElement, HIGHLIGHT_COLORS } from '../../engines/docEngine';
import {
  displayToFullPageCoords,
  fullPageToDisplayCoords,
  processCanvasPipelineAsync,
  type CropBox,
} from '../../engines/epaperCanvas';
import { PdfPageCache } from '../../engines/pdfCache';
import { renderPdfPageCanvas, renderPdfTextOverlay } from '../../engines/pdfEngine';
import { createObjectUrlForUri } from '../../services/storageService';
import { clamp } from '../../utils/formatters';

interface PdfCanvasViewportProps {
  item: LibraryItem;
  pdfDoc: PDFDocumentProxy | null;
  capturedPages: CapturedPage[];
  pageCache: PdfPageCache;
  currentPage: number;
  readerState: ReaderState;
  pinsForCurrentPage: Note[];
  highlightsForCurrentPage?: Note[];
  pinDropMode: boolean;
  highlightPenMode?: boolean;
  activeHighlightColor?: HighlightColor;
  onPlacePin: (coords: { x: number; y: number; page: number; spreadSide?: 'left' | 'right' }) => void;
  onClickPin: (noteId: string) => void;
  onCreateRectHighlight?: (coords: {
    rect: { x: number; y: number; w: number; h: number };
    page: number;
    spreadSide?: 'left' | 'right';
  }) => void;
  onClickHighlight?: (noteId: string) => void;
  onChangeZoom?: (zoom: number) => void;
  onWillDoubleTapZoom?: () => void;
  onCoverGenerated?: (canvas: HTMLCanvasElement) => void;
}

interface RenderedMeta {
  page: number;
  cropBox: CropBox;
  spreadSide: 'left' | 'right';
  rawWidth: number;
}

export function PdfCanvasViewport({
  item,
  pdfDoc,
  capturedPages,
  pageCache,
  currentPage,
  readerState,
  pinsForCurrentPage,
  highlightsForCurrentPage = [],
  pinDropMode,
  highlightPenMode = false,
  activeHighlightColor = 'amber',
  onPlacePin,
  onClickPin,
  onCreateRectHighlight,
  onClickHighlight,
  onChangeZoom,
  onWillDoubleTapZoom,
  onCoverGenerated,
}: PdfCanvasViewportProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLCanvasElement | null>(null);
  const pageSurfaceRef = useRef<HTMLDivElement | null>(null);
  const textLayerHostRef = useRef<HTMLDivElement | null>(null);
  const highlightsRef = useRef<Note[]>(highlightsForCurrentPage);
  highlightsRef.current = highlightsForCurrentPage;
  const coverUriRef = useRef(item.coverUri);
  coverUriRef.current = item.coverUri;
  const onCoverGeneratedRef = useRef(onCoverGenerated);
  onCoverGeneratedRef.current = onCoverGenerated;

  const [rendering, setRendering] = useState(false);
  const [renderedMeta, setRenderedMeta] = useState<RenderedMeta | null>(null);
  const [penDraft, setPenDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const penStartRef = useRef<{ dx: number; dy: number } | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? Math.max(320, window.innerHeight - 104) : 680,
  }));
  const [livePinch, setLivePinch] = useState<{
    scale: number;
    originX: number;
    originY: number;
  } | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastPointerTypeRef = useRef<string>('touch');
  const didDragRef = useRef(false);
  const recentPinchAtRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    liveScale: number;
    originX: number;
    originY: number;
    midClientX: number;
    midClientY: number;
  } | null>(null);

  const colorMode = readerState.epaperColorMode || 'smart';
  const zoom = clamp(readerState.canvasZoom || 1, 0.75, 3.0);
  const fitMode = readerState.fitMode || 'width';

  // Measure available reader viewport width/height for proportional zoom on every screen
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || window.innerWidth;
      const h = Math.max(280, window.innerHeight - 104);
      setViewportSize({ w, h });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const availW = Math.max(220, viewportSize.w - (viewportSize.w >= 640 ? 32 : 0));
  const availH = Math.max(260, viewportSize.h - (viewportSize.w >= 640 ? 16 : 8));
  const aspect = renderedMeta
    ? renderedMeta.cropBox.sh / Math.max(1, renderedMeta.cropBox.sw)
    : 1.33;

  const baseWidth =
    fitMode === 'width'
      ? Math.max(220, Math.min(availW, 920))
      : Math.max(200, Math.min(availW, Math.round(availH / Math.max(0.4, aspect))));

  const displayWidth = Math.round(baseWidth * zoom);

  // Bucketed rasterization width keeps zoomed & auto-cropped ink sharp without thrashing cache
  const dpr = Math.min(2.2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const cropOversample = readerState.autoCrop ? 1.4 : 1;
  const desiredPx = Math.round(displayWidth * dpr * cropOversample);
  const renderBucketWidth = desiredPx <= 1500 ? 1500 : desiredPx <= 2200 ? 2200 : 2800;

  const makeCacheKey = useCallback(
    (page: number, bucketWidth: number) =>
      `${item.id}:${page}:w${bucketWidth}:${readerState.theme}:${readerState.contrast.toFixed(2)}:${
        readerState.epaperFilter ? 1 : 0
      }:${colorMode}:${readerState.autoCrop ? 1 : 0}:${readerState.splitSpread ? 1 : 0}:${
        readerState.spreadSide
      }`,
    [
      item.id,
      readerState.theme,
      readerState.contrast,
      readerState.epaperFilter,
      colorMode,
      readerState.autoCrop,
      readerState.splitSpread,
      readerState.spreadSide,
    ]
  );

  const applyCanvasTextHighlights = useCallback((host: HTMLElement | null, list: Note[]) => {
    if (!host) return;
    const layer = host.querySelector<HTMLElement>('.textLayer') ?? host;
    layer.querySelectorAll('mark.inkly-highlight').forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
    });
    const textHl = list.filter((n) => n.anchorType === 'text');
    if (textHl.length > 0) {
      applyHighlightsToElement(layer, textHl);
    }
  }, []);

  // Sync TextLayer dimensions when PDF canvas renders or resizes
  const syncTextLayer = useCallback(
    async (page: number, meta: RenderedMeta, bucketWidth: number, signal: AbortSignal) => {
      const container = textLayerHostRef.current;
      const canvas = canvasHostRef.current;
      if (!container || !canvas || item.type !== 'pdf' || !pdfDoc || item.isScanned) {
        if (container) container.innerHTML = '';
        return;
      }
      const currentDisplayWidth = canvas.clientWidth || displayWidth;
      if (currentDisplayWidth <= 10) return;

      await renderPdfTextOverlay(pdfDoc, page, container, {
        rawTargetWidth: bucketWidth,
        displayWidth: currentDisplayWidth,
        cropBox: meta.cropBox,
        splitSpread: readerState.splitSpread,
        spreadSide: readerState.spreadSide,
        rawPageWidth: meta.rawWidth,
        signal,
      });
      if (!signal.aborted) {
        applyCanvasTextHighlights(container, highlightsRef.current);
      }
    },
    [
      item.type,
      item.isScanned,
      pdfDoc,
      displayWidth,
      readerState.splitSpread,
      readerState.spreadSide,
      applyCanvasTextHighlights,
    ]
  );

  // Immediately repaint text highlights on PDF Canvas when highlights are added/recolored/deleted
  useEffect(() => {
    if (item.type !== 'pdf' || item.isScanned) return;
    applyCanvasTextHighlights(textLayerHostRef.current, highlightsForCurrentPage);
  }, [item.type, item.isScanned, highlightsForCurrentPage, applyCanvasTextHighlights]);

  // Render active page + deferred prefetch of adjacent PDF pages
  useEffect(() => {
    const abortController = new AbortController();
    let prefetchTimer: number | null = null;

    const render = async () => {
      setRendering(true);
      try {
        if (item.type === 'pdf' && pdfDoc) {
          const safePage = clamp(currentPage, 1, pdfDoc.numPages);
          const cacheKey = makeCacheKey(safePage, renderBucketWidth);

          let rawCanvas = pageCache.getRawPage(item.id, safePage, renderBucketWidth);
          if (!rawCanvas) {
            rawCanvas = await renderPdfPageCanvas(
              pdfDoc,
              safePage,
              renderBucketWidth,
              abortController.signal
            );
            if (abortController.signal.aborted) return;
            pageCache.setRawPage(item.id, safePage, rawCanvas, renderBucketWidth);
          }

          if (safePage === 1 && !coverUriRef.current && onCoverGeneratedRef.current) {
            onCoverGeneratedRef.current(rawCanvas);
          }

          let processed = pageCache.getProcessedPage(cacheKey);
          if (!processed) {
            const clone = document.createElement('canvas');
            clone.width = rawCanvas.width;
            clone.height = rawCanvas.height;
            const cctx = clone.getContext('2d', { willReadFrequently: true });
            cctx?.drawImage(rawCanvas, 0, 0);

            processed = await processCanvasPipelineAsync(
              clone,
              {
                theme: readerState.theme,
                contrast: readerState.contrast,
                epaperFilter: readerState.epaperFilter,
                epaperColorMode: colorMode,
                autoCrop: readerState.autoCrop,
                splitSpread: readerState.splitSpread,
                spreadSide: readerState.spreadSide,
              },
              abortController.signal
            );
            if (abortController.signal.aborted) return;
            pageCache.setProcessedPage(cacheKey, processed);
          }

          const host = canvasHostRef.current;
          if (host && !abortController.signal.aborted) {
            host.width = processed.canvas.width;
            host.height = processed.canvas.height;
            const ctx = host.getContext('2d');
            ctx?.drawImage(processed.canvas, 0, 0);

            const meta: RenderedMeta = {
              page: safePage,
              cropBox: processed.cropBox,
              spreadSide: readerState.spreadSide,
              rawWidth: rawCanvas.width,
            };
            setRenderedMeta(meta);
            syncTextLayer(safePage, meta, renderBucketWidth, abortController.signal).catch(
              () => undefined
            );

            // Delay neighbor prefetch slightly so rapid theme/page taps aren't queued behind background work
            prefetchTimer = window.setTimeout(() => {
              const neighbors = [safePage + 1, safePage - 1].filter(
                (p) =>
                  p >= 1 &&
                  p <= pdfDoc.numPages &&
                  !pageCache.getRawPage(item.id, p, renderBucketWidth)
              );
              for (const neighbor of neighbors) {
                if (abortController.signal.aborted) break;
                renderPdfPageCanvas(pdfDoc, neighbor, renderBucketWidth, abortController.signal)
                  .then((c) => {
                    if (!abortController.signal.aborted) {
                      pageCache.setRawPage(item.id, neighbor, c, renderBucketWidth);
                    }
                  })
                  .catch(() => undefined);
              }
            }, 350);
          }
          return;
        }

        if (item.type === 'book-capture' && capturedPages.length > 0) {
          const safePage = clamp(currentPage, 1, capturedPages.length);
          const pageRow = capturedPages[safePage - 1];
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

          const processed = await processCanvasPipelineAsync(
            raw,
            {
              theme: readerState.theme,
              contrast: readerState.contrast,
              epaperFilter: readerState.epaperFilter,
              epaperColorMode: colorMode,
              autoCrop: readerState.autoCrop,
              splitSpread: readerState.splitSpread,
              spreadSide: readerState.spreadSide,
            },
            abortController.signal
          );

          const host = canvasHostRef.current;
          if (host && !abortController.signal.aborted) {
            host.width = processed.canvas.width;
            host.height = processed.canvas.height;
            const ctx = host.getContext('2d');
            ctx?.drawImage(processed.canvas, 0, 0);
            setRenderedMeta({
              page: safePage,
              cropBox: processed.cropBox,
              spreadSide: readerState.spreadSide,
              rawWidth: raw.width,
            });
          }
        }
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (name !== 'AbortError' && name !== 'RenderingCancelledException') {
          console.error('Canvas render error:', err);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setRendering(false);
        }
      }
    };

    render();
    return () => {
      if (prefetchTimer !== null) clearTimeout(prefetchTimer);
      abortController.abort();
    };
  }, [
    item.id,
    item.type,
    pdfDoc,
    capturedPages,
    currentPage,
    renderBucketWidth,
    makeCacheKey,
    pageCache,
    readerState.theme,
    readerState.contrast,
    readerState.epaperFilter,
    colorMode,
    readerState.autoCrop,
    readerState.splitSpread,
    readerState.spreadSide,
    syncTextLayer,
  ]);

  // Re-align TextLayer when viewport resizes or zoom changes
  useEffect(() => {
    const surface = pageSurfaceRef.current;
    if (!surface || !renderedMeta || item.type !== 'pdf' || item.isScanned) return;
    let ac = new AbortController();
    const ro = new ResizeObserver(() => {
      ac.abort();
      ac = new AbortController();
      syncTextLayer(renderedMeta.page, renderedMeta, renderBucketWidth, ac.signal).catch(
        () => undefined
      );
    });
    ro.observe(surface);
    return () => {
      ro.disconnect();
      ac.abort();
    };
  }, [renderedMeta, renderBucketWidth, item.type, item.isScanned, syncTextLayer]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  }, []);

  // Native non-passive touch listeners for smooth 2-finger pinch-to-zoom on Android/iOS
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const getDist = (t0: Touch, t1: Touch) =>
      Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2 && !readerState.lockTouch && !pinDropMode && !highlightPenMode && onChangeZoom) {
        cancelLongPress();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const startDist = getDist(t0, t1);
        const midClientX = (t0.clientX + t1.clientX) / 2;
        const midClientY = (t0.clientY + t1.clientY) / 2;
        const surfRect = pageSurfaceRef.current?.getBoundingClientRect();
        const originX = surfRect ? clamp(midClientX - surfRect.left, 0, surfRect.width) : 0;
        const originY = surfRect ? clamp(midClientY - surfRect.top, 0, surfRect.height) : 0;

        pinchRef.current = {
          startDist,
          startZoom: zoom,
          liveScale: 1,
          originX,
          originY,
          midClientX,
          midClientY,
        };
        setLivePinch({ scale: 1, originX, originY });
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        cancelLongPress();
        const dist = getDist(e.touches[0], e.touches[1]);
        const rawScale = dist / Math.max(12, pinchRef.current.startDist);
        const minScale = 0.75 / pinchRef.current.startZoom;
        const maxScale = 3.0 / pinchRef.current.startZoom;
        const liveScale = clamp(rawScale, minScale, maxScale);
        pinchRef.current.liveScale = liveScale;
        const { originX, originY } = pinchRef.current;
        setLivePinch({ scale: liveScale, originX, originY });
      }
    };

    const finishPinch = (e: TouchEvent) => {
      if (!pinchRef.current || e.touches.length >= 2) return;
      const { startZoom, liveScale, originX, originY, midClientX, midClientY } = pinchRef.current;
      pinchRef.current = null;
      setLivePinch(null);
      recentPinchAtRef.current = Date.now();

      const nextZoom = clamp(Number((startZoom * liveScale).toFixed(2)), 0.75, 3.0);
      if (Math.abs(nextZoom - startZoom) >= 0.02 && onChangeZoom) {
        const ratio = nextZoom / startZoom;
        const prevScrollLeft = container.scrollLeft;
        const contRect = container.getBoundingClientRect();
        const relXInCont = midClientX - contRect.left;
        const relYInWin = midClientY;
        const prevScrollY = window.scrollY;
        const surfTopBefore = pageSurfaceRef.current?.getBoundingClientRect().top ?? 0;

        onChangeZoom(nextZoom);

        requestAnimationFrame(() => {
          const targetScrollLeft = Math.max(0, (prevScrollLeft + relXInCont) * ratio - relXInCont);
          container.scrollLeft = targetScrollLeft;
          const nextSurfaceTop = pageSurfaceRef.current?.getBoundingClientRect().top ?? surfTopBefore;
          const desiredSurfaceTop = relYInWin - originY * ratio;
          const deltaY = nextSurfaceTop - desiredSurfaceTop;
          if (Math.abs(deltaY) > 2) {
            window.scrollTo({ top: Math.max(0, prevScrollY + deltaY), behavior: 'auto' });
          }
          // Keep originX referenced cleanly if container started centered
          void originX;
        });
      }
    };

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', finishPinch, { passive: true });
    container.addEventListener('touchcancel', finishPinch, { passive: true });
    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', finishPinch);
      container.removeEventListener('touchcancel', finishPinch);
    };
  }, [zoom, readerState.lockTouch, pinDropMode, highlightPenMode, onChangeZoom, cancelLongPress]);

  const emitPinAtClient = (clientX: number, clientY: number) => {
    const rect = pageSurfaceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = clamp((clientX - rect.left) / Math.max(1, rect.width), 0.02, 0.98);
    const dy = clamp((clientY - rect.top) / Math.max(1, rect.height), 0.02, 0.98);
    const pageCoords = renderedMeta
      ? displayToFullPageCoords(dx, dy, renderedMeta.cropBox)
      : { x: dx, y: dy };

    onPlacePin({
      x: pageCoords.x,
      y: pageCoords.y,
      page: currentPage,
      spreadSide: readerState.splitSpread ? readerState.spreadSide : undefined,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = e.pointerType || 'touch';
    if (pinchRef.current || !e.isPrimary) {
      cancelLongPress();
      return;
    }
    didDragRef.current = false;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };

    if (highlightPenMode && !readerState.lockTouch) {
      const rect = pageSurfaceRef.current?.getBoundingClientRect();
      if (rect) {
        const dx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
        const dy = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
        penStartRef.current = { dx, dy };
        setPenDraft({ x: dx, y: dy, w: 0, h: 0 });
      }
      return;
    }

    if (readerState.lockTouch || pinDropMode) return;
    // Allow native touch long-press text selection on selectable PDFs; long-press pin stays active on scanned PDFs & Captures
    if (item.type === 'pdf' && !item.isScanned) return;

    longPressTriggeredRef.current = false;
    const cx = e.clientX;
    const cy = e.clientY;
    longPressTimerRef.current = window.setTimeout(() => {
      if (!pinchRef.current && !didDragRef.current) {
        longPressTriggeredRef.current = true;
        emitPinAtClient(cx, cy);
      }
    }, 450);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (highlightPenMode && penStartRef.current) {
      const rect = pageSurfaceRef.current?.getBoundingClientRect();
      if (rect) {
        const curX = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
        const curY = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
        const sx = penStartRef.current.dx;
        const sy = penStartRef.current.dy;
        setPenDraft({
          x: Math.min(sx, curX),
          y: Math.min(sy, curY),
          w: Math.abs(curX - sx),
          h: Math.max(0.022, Math.abs(curY - sy)),
        });
      }
      return;
    }
    if (!longPressOriginRef.current) return;
    const dist = Math.hypot(
      e.clientX - longPressOriginRef.current.x,
      e.clientY - longPressOriginRef.current.y
    );
    if (dist > 9) {
      didDragRef.current = true;
      cancelLongPress();
    }
  };

  const finishPenStroke = () => {
    cancelLongPress();
    if (!highlightPenMode || !penStartRef.current) return;
    const draft = penDraft;
    penStartRef.current = null;
    setPenDraft(null);
    if (!draft || draft.w < 0.025 || !onCreateRectHighlight) return;
    didDragRef.current = true;
    const p1 = renderedMeta
      ? displayToFullPageCoords(draft.x, draft.y, renderedMeta.cropBox)
      : { x: draft.x, y: draft.y };
    const p2 = renderedMeta
      ? displayToFullPageCoords(draft.x + draft.w, draft.y + draft.h, renderedMeta.cropBox)
      : { x: draft.x + draft.w, y: draft.y + draft.h };

    onCreateRectHighlight({
      rect: {
        x: Math.min(p1.x, p2.x),
        y: Math.min(p1.y, p2.y),
        w: Math.max(0.02, Math.abs(p2.x - p1.x)),
        h: Math.max(0.018, Math.abs(p2.y - p1.y)),
      },
      page: currentPage,
      spreadSide: readerState.splitSpread ? readerState.spreadSide : undefined,
    });
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - recentPinchAtRef.current < 340) {
      e.stopPropagation();
      return;
    }
    if (didDragRef.current) {
      didDragRef.current = false;
      e.stopPropagation();
      return;
    }
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      e.stopPropagation();
      return;
    }
    if (pinDropMode) {
      e.stopPropagation();
      emitPinAtClient(e.clientX, e.clientY);
      return;
    }

    const target = e.target as HTMLElement;
    const mark = target.closest<HTMLElement>('mark.inkly-highlight[data-note-id]');
    if (mark) {
      e.stopPropagation();
      const noteId = mark.getAttribute('data-note-id');
      if (noteId) onClickHighlight?.(noteId);
      return;
    }
    if (target.closest('button, a, [data-pin-dot="true"], [data-rect-hl="true"]')) return;

    // Double-tap to toggle 100% <-> 175% zoom cleanly (centered around tap)
    if (!readerState.lockTouch && onChangeZoom && e.detail >= 2) {
      e.stopPropagation();
      onWillDoubleTapZoom?.();
      window.getSelection()?.removeAllRanges();
      lastTapRef.current = null;
      const nextZoom = zoom > 1.15 ? 1.0 : 1.75;
      const rect = pageSurfaceRef.current?.getBoundingClientRect();
      const relX = rect ? clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1) : 0.5;
      onChangeZoom(nextZoom);
      requestAnimationFrame(() => {
        const cont = scrollContainerRef.current;
        if (cont && nextZoom > 1.05) {
          const newW = baseWidth * nextZoom;
          cont.scrollLeft = Math.max(0, relX * newW - cont.clientWidth / 2);
        }
      });
      return;
    }

    // Touch browsers often emit e.detail === 1 on rapid double taps -> detect via timer
    if (!readerState.lockTouch && onChangeZoom && lastPointerTypeRef.current !== 'mouse') {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        now - prev.time < 280 &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32
      ) {
        lastTapRef.current = null;
        e.stopPropagation();
        onWillDoubleTapZoom?.();
        window.getSelection()?.removeAllRanges();
        const nextZoom = zoom > 1.15 ? 1.0 : 1.75;
        const rect = pageSurfaceRef.current?.getBoundingClientRect();
        const relX = rect ? clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1) : 0.5;
        onChangeZoom(nextZoom);
        requestAnimationFrame(() => {
          const cont = scrollContainerRef.current;
          if (cont && nextZoom > 1.05) {
            const newW = baseWidth * nextZoom;
            cont.scrollLeft = Math.max(0, relX * newW - cont.clientWidth / 2);
          }
        });
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
    }
  };

  // Sync pin & rect highlight overlays with rendered page
  const syncedPins =
    renderedMeta && renderedMeta.page === currentPage ? pinsForCurrentPage : [];
  const syncedRectHighlights =
    renderedMeta && renderedMeta.page === currentPage
      ? highlightsForCurrentPage.filter((h) => Boolean(h.anchorMeta?.rect))
      : [];

  return (
    <div
      ref={scrollContainerRef}
      className="w-full h-full flex-1 overflow-auto flex px-0 sm:px-4 py-0 sm:py-3"
    >
      <div
        ref={pageSurfaceRef}
        data-testid="reader-page-surface"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPenStroke}
        onPointerCancel={finishPenStroke}
        onPointerLeave={cancelLongPress}
        onClick={handleSurfaceClick}
        style={{
          width: `${displayWidth}px`,
          touchAction: highlightPenMode ? 'none' : undefined,
          boxShadow: 'var(--inkly-cover-shadow)',
          transform: livePinch ? `scale(${livePinch.scale})` : undefined,
          transformOrigin: livePinch
            ? `${livePinch.originX}px ${livePinch.originY}px`
            : undefined,
        }}
        className={`relative m-auto shrink-0 border-0 sm:border sm:border-[var(--inkly-border)]/70 sm:rounded-md overflow-hidden transition-opacity duration-150 ${
          pinDropMode || highlightPenMode
            ? 'cursor-crosshair ring-2 ring-[var(--inkly-accent)]'
            : ''
        } ${rendering ? 'opacity-85' : 'opacity-100'}`}
      >
        <canvas
          ref={canvasHostRef}
          data-testid="reader-page-canvas"
          className="block w-full h-auto"
        />

        {/* Selectable PDF Text Layer for non-scanned PDFs */}
        {item.type === 'pdf' && !item.isScanned && (
          <div
            ref={textLayerHostRef}
            className={`inkly-pdf-textlayer absolute inset-0 overflow-hidden ${
              pinDropMode || highlightPenMode || readerState.lockTouch
                ? 'pointer-events-none select-none'
                : 'select-text'
            }`}
          />
        )}

        {/* Saved Canvas Rect Highlight Strips (for scanned books / Highlighter Pen) */}
        {syncedRectHighlights.map((hl) => {
          const r = hl.anchorMeta!.rect!;
          const topLeft = renderedMeta
            ? fullPageToDisplayCoords(r.x, r.y, renderedMeta.cropBox)
            : { x: r.x, y: r.y };
          const botRight = renderedMeta
            ? fullPageToDisplayCoords(r.x + r.w, r.y + r.h, renderedMeta.cropBox)
            : { x: r.x + r.w, y: r.y + r.h };
          const c = HIGHLIGHT_COLORS[hl.anchorMeta?.color || 'amber'];
          const bg = readerState.theme === 'oled' ? c.bgDark : c.bgLight;
          const bd = readerState.theme === 'oled' ? c.bdDark : c.bdLight;

          return (
            <button
              key={hl.id}
              type="button"
              data-rect-hl="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onClickHighlight?.(hl.id);
              }}
              aria-label={`Highlight: ${hl.contextLabel}`}
              style={{
                left: `${Math.max(0, topLeft.x) * 100}%`,
                top: `${Math.max(0, topLeft.y) * 100}%`,
                width: `${Math.max(2, (botRight.x - topLeft.x) * 100)}%`,
                height: `${Math.max(1.5, (botRight.y - topLeft.y) * 100)}%`,
                backgroundColor: bg,
                borderBottom: `2px solid ${bd}`,
              }}
              className="absolute z-[5] rounded-sm hover:opacity-90"
            />
          );
        })}

        {/* Active Drag Highlighter Pen Preview */}
        {penDraft && penDraft.w > 0.01 && (
          <div
            style={{
              left: `${penDraft.x * 100}%`,
              top: `${penDraft.y * 100}%`,
              width: `${penDraft.w * 100}%`,
              height: `${penDraft.h * 100}%`,
              backgroundColor:
                readerState.theme === 'oled'
                  ? HIGHLIGHT_COLORS[activeHighlightColor].bgDark
                  : HIGHLIGHT_COLORS[activeHighlightColor].bgLight,
              borderBottom: `2px solid ${HIGHLIGHT_COLORS[activeHighlightColor].swatch}`,
            }}
            className="absolute z-[6] rounded-sm pointer-events-none"
          />
        )}

        {/* Synced Spatial Pin Dots */}
        {syncedPins.map((pin) => {
          const rawX = pin.anchorMeta?.x ?? 0.5;
          const rawY = pin.anchorMeta?.y ?? 0.5;
          const pos = renderedMeta
            ? fullPageToDisplayCoords(rawX, rawY, renderedMeta.cropBox)
            : { x: rawX, y: rawY };

          return (
            <button
              key={pin.id}
              type="button"
              data-pin-dot="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onClickPin(pin.id);
              }}
              style={{
                left: `${pos.x * 100}%`,
                top: `${pos.y * 100}%`,
                backgroundColor: 'var(--inkly-accent)',
                color: 'var(--inkly-bg)',
                borderColor: 'var(--inkly-bg)',
              }}
              title={pin.content}
              aria-label={`Spatial pin note: ${pin.contextLabel}`}
              className="absolute z-10 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 shadow-md flex items-center justify-center text-xs font-mono hover:scale-110 transition-transform"
            >
              •
            </button>
          );
        })}
      </div>

      {/* Live Pinch Zoom HUD */}
      {livePinch && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-3 py-1 text-xs font-mono rounded-full bg-[var(--inkly-ink)] text-[var(--inkly-bg)] shadow-lg pointer-events-none">
          {Math.round(clamp(zoom * livePinch.scale, 0.75, 3.0) * 100)}%
        </div>
      )}
    </div>
  );
}
