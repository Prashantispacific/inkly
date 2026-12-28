import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerCode from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { CropBox } from './epaperCanvas';

let workerBlobUrl: string | null = null;

function ensurePdfWorker(): void {
  if (workerBlobUrl) return;
  const blob = new Blob([pdfWorkerCode], { type: 'text/javascript' });
  workerBlobUrl = URL.createObjectURL(blob);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerBlobUrl;
}

export interface ReflowBlock {
  type: 'heading' | 'paragraph';
  text: string;
}

export interface ReflowResult {
  blocks: ReflowBlock[];
  hasBrokenUnicode: boolean;
}

export interface PdfTocEntry {
  id: string;
  title: string;
  page: number;
  level: number;
}

export interface PdfSearchMatch {
  page: number;
  snippet: string;
  matchIndex: number;
}

export async function loadPdfDocument(buffer: ArrayBuffer): Promise<PDFDocumentProxy> {
  ensurePdfWorker();
  const data = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data });
  return await loadingTask.promise;
}

export async function detectPdfProfile(
  doc: PDFDocumentProxy
): Promise<{ isScanned: boolean; preferCanvas: boolean; hasBrokenUnicode: boolean }> {
  const sampleCount = Math.min(6, doc.numPages);
  if (sampleCount === 0) {
    return { isScanned: false, preferCanvas: false, hasBrokenUnicode: false };
  }

  let totalChars = 0;
  let brokenChars = 0;
  let hasIndicScript = false;

  for (let p = 1; p <= sampleCount; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if ('str' in item) {
        const s = item.str.trim();
        totalChars += s.length;
        for (let i = 0; i < s.length; i++) {
          const code = s.charCodeAt(i);
          if (code === 0xfffd || code === 0x0000) brokenChars++;
        }
        if (/[\u0900-\u0D7F]/.test(s)) {
          hasIndicScript = true;
        }
      }
    }
  }

  const isScanned = totalChars / sampleCount < 20;
  const hasBrokenUnicode = totalChars > 20 && brokenChars / totalChars > 0.03;
  return {
    isScanned,
    preferCanvas: isScanned || hasIndicScript || hasBrokenUnicode,
    hasBrokenUnicode,
  };
}

export async function detectScannedPdf(doc: PDFDocumentProxy): Promise<boolean> {
  const { isScanned } = await detectPdfProfile(doc);
  return isScanned;
}

export async function renderPdfPageCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  targetWidth = 1480,
  signal?: AbortSignal
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.max(1.4, Math.min(3.0, targetWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({ canvasContext: ctx, viewport });
  const onAbort = () => {
    try {
      renderTask.cancel();
    } catch {
      // Ignore already finished task
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await renderTask.promise;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  return canvas;
}

/**
 * Renders PDF.js's selectable TextLayer aligned to the active CropBox / Spread view.
 */
export async function renderPdfTextOverlay(
  doc: PDFDocumentProxy,
  pageNumber: number,
  container: HTMLElement,
  opts: {
    rawTargetWidth?: number;
    displayWidth: number;
    cropBox: CropBox;
    splitSpread: boolean;
    spreadSide: 'left' | 'right';
    rawPageWidth: number;
    signal?: AbortSignal;
  }
): Promise<void> {
  container.innerHTML = '';
  const page = await doc.getPage(pageNumber);
  if (opts.signal?.aborted) return;

  const baseViewport = page.getViewport({ scale: 1 });
  const targetWidth = opts.rawTargetWidth ?? 1480;
  const scale = Math.max(1.4, Math.min(3.0, targetWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });
  const textContent = await page.getTextContent();
  if (opts.signal?.aborted) return;

  const layerDiv = document.createElement('div');
  layerDiv.className = 'textLayer';
  layerDiv.style.width = `${Math.round(viewport.width)}px`;
  layerDiv.style.height = `${Math.round(viewport.height)}px`;
  layerDiv.style.setProperty('--scale-factor', String(scale));

  const halfOffsetX =
    opts.splitSpread && opts.spreadSide === 'right'
      ? Math.floor(opts.rawPageWidth / 2)
      : 0;
  const originX = halfOffsetX + opts.cropBox.sx;
  const originY = opts.cropBox.sy;
  const cssScale = opts.displayWidth / Math.max(1, opts.cropBox.sw);

  layerDiv.style.transform = `scale(${cssScale}) translate(${-originX}px, ${-originY}px)`;
  layerDiv.style.transformOrigin = '0 0';

  container.appendChild(layerDiv);

  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: textContent,
    container: layerDiv,
    viewport,
  });

  const onAbort = () => {
    try {
      textLayer.cancel();
    } catch {
      // Ignore
    }
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await textLayer.render();
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

interface TextRun {
  x: number;
  y: number;
  w: number;
  str: string;
  fontSize: number;
  brokenGlyphs: number;
}

interface RawLine {
  y: number;
  xStart: number;
  xEnd: number;
  text: string;
  fontSize: number;
  brokenGlyphs: number;
}

function joinSortedRuns(runs: TextRun[]): string {
  if (runs.length === 0) return '';
  const sorted = [...runs].sort((a, b) => a.x - b.x);
  let out = sorted[0].str;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const gap = curr.x - (prev.x + prev.w);
    const needsSpace =
      !out.endsWith(' ') &&
      !curr.str.startsWith(' ') &&
      gap > Math.max(1.2, prev.fontSize * 0.14);
    out += (needsSpace ? ' ' : '') + curr.str;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function orderRunsIntoLines(runs: TextRun[], pageWidth: number): RawLine[] {
  if (runs.length === 0) return [];

  // Detect two-column layout if there's a consistent vertical gutter near mid-page
  const mid = pageWidth * 0.5;
  const leftRuns = runs.filter((r) => r.x + r.w <= mid + 10);
  const rightRuns = runs.filter((r) => r.x >= mid - 10);
  const crossingRuns = runs.filter((r) => r.x < mid - 15 && r.x + r.w > mid + 15);
  const isTwoColumn =
    pageWidth > 200 &&
    leftRuns.length >= 6 &&
    rightRuns.length >= 6 &&
    crossingRuns.length <= Math.max(2, runs.length * 0.06);

  const buckets = isTwoColumn ? [leftRuns, rightRuns] : [runs];
  const allLines: RawLine[] = [];

  for (const bucket of buckets) {
    const rowGroups: Array<{ y: number; runs: TextRun[] }> = [];
    for (const run of bucket) {
      const yBucket = Math.round(run.y / 3) * 3;
      const existing = rowGroups.find((g) => Math.abs(g.y - yBucket) <= 4);
      if (existing) {
        existing.runs.push(run);
      } else {
        rowGroups.push({ y: yBucket, runs: [run] });
      }
    }

    rowGroups.sort((a, b) => b.y - a.y);

    for (const g of rowGroups) {
      const text = joinSortedRuns(g.runs);
      if (!text) continue;
      const maxFont = g.runs.reduce((m, r) => Math.max(m, r.fontSize), 10);
      const xStart = g.runs.reduce((m, r) => Math.min(m, r.x), Infinity);
      const xEnd = g.runs.reduce((m, r) => Math.max(m, r.x + r.w), 0);
      const brokenGlyphs = g.runs.reduce((sum, r) => sum + r.brokenGlyphs, 0);
      allLines.push({ y: g.y, xStart, xEnd, text, fontSize: maxFont, brokenGlyphs });
    }
  }

  return allLines;
}

async function extractRawLines(doc: PDFDocumentProxy, pageNumber: number): Promise<RawLine[]> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const runs: TextRun[] = [];

  for (const raw of content.items) {
    if (!('str' in raw)) continue;
    let brokenGlyphs = 0;
    for (let i = 0; i < raw.str.length; i++) {
      const code = raw.str.charCodeAt(i);
      if (code === 0x0000 || code === 0xfffd) brokenGlyphs++;
    }
    const str = raw.str.replace(/\u0000/g, '');
    if (!str.trim()) continue;
    const fontSize =
      Math.hypot(raw.transform[0], raw.transform[1]) ||
      Math.hypot(raw.transform[2], raw.transform[3]) ||
      12;
    runs.push({
      x: raw.transform[4],
      y: raw.transform[5],
      w: Math.max(0, raw.width || 0),
      str,
      fontSize,
      brokenGlyphs,
    });
  }

  return orderRunsIntoLines(runs, viewport.width);
}

export async function detectRepeatingHeadersFooters(doc: PDFDocumentProxy): Promise<Set<string>> {
  const repeating = new Set<string>();
  const samplePages = Math.min(6, doc.numPages);
  if (samplePages < 3) return repeating;

  const edgeCounts = new Map<string, number>();
  for (let p = 1; p <= samplePages; p++) {
    const lines = await extractRawLines(doc, p);
    if (lines.length === 0) continue;
    const candidates = [lines[0]?.text, lines[lines.length - 1]?.text].filter(Boolean) as string[];
    for (const c of candidates) {
      const normalized = c.replace(/\d+/g, '#').trim();
      if (normalized.length > 1 && normalized.length < 70) {
        edgeCounts.set(normalized, (edgeCounts.get(normalized) ?? 0) + 1);
      }
    }
  }

  for (const [text, count] of edgeCounts.entries()) {
    if (count >= Math.max(2, Math.floor(samplePages * 0.6))) {
      repeating.add(text);
    }
  }
  return repeating;
}

export async function extractSmartReflow(
  doc: PDFDocumentProxy,
  pageNumber: number,
  repeatingPatterns: Set<string>
): Promise<ReflowResult> {
  const rawLines = await extractRawLines(doc, pageNumber);
  if (rawLines.length === 0) {
    return { blocks: [], hasBrokenUnicode: false };
  }

  const filtered = rawLines.filter((line, idx) => {
    const isEdge = idx === 0 || idx === rawLines.length - 1;
    if (isEdge && /^\d{1,4}$/.test(line.text)) return false;
    const normalized = line.text.replace(/\d+/g, '#').trim();
    if (isEdge && repeatingPatterns.has(normalized)) return false;
    return true;
  });

  if (filtered.length === 0) {
    return { blocks: [], hasBrokenUnicode: false };
  }

  let totalChars = 0;
  let brokenChars = 0;
  for (const line of filtered) {
    totalChars += line.text.length;
    brokenChars += line.brokenGlyphs;
  }
  const hasBrokenUnicode = brokenChars >= 3 || (totalChars > 20 && brokenChars / totalChars > 0.04);

  const fontSizes = filtered.map((l) => l.fontSize).sort((a, b) => a - b);
  const medianFont = fontSizes[Math.floor((fontSizes.length - 1) / 2)] || 12;

  const gaps: number[] = [];
  for (let i = 1; i < filtered.length; i++) {
    const g = Math.abs(filtered[i - 1].y - filtered[i].y);
    if (g > 0 && g < medianFont * 4) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  const typicalGap = gaps[Math.floor(gaps.length / 2)] || medianFont * 1.4;

  // Estimate left body margin & typical line right edge to detect indented paragraphs
  const bodyLines = filtered.filter((l) => l.fontSize < medianFont * 1.24 && l.text.length > 20);
  const leftEdges = (bodyLines.length > 0 ? bodyLines : filtered).map((l) => l.xStart).sort((a, b) => a - b);
  const bodyLeftX = leftEdges[Math.min(leftEdges.length - 1, Math.floor(leftEdges.length * 0.2))] ?? 0;

  const blocks: ReflowBlock[] = [];
  let buffer = '';
  let bufferType: 'heading' | 'paragraph' = 'paragraph';

  const flush = () => {
    if (buffer.trim()) {
      blocks.push({ type: bufferType, text: buffer.trim() });
    }
    buffer = '';
    bufferType = 'paragraph';
  };

  for (let i = 0; i < filtered.length; i++) {
    const line = filtered[i];
    const isHeading = line.fontSize >= medianFont * 1.24 && line.text.length < 110;
    const rawGap = i > 0 ? filtered[i - 1].y - line.y : 0;
    // Negative rawGap indicates column jump upward -> start new paragraph
    const bigGap = i > 0 && (rawGap < -medianFont || rawGap > typicalGap * 1.45);
    const isIndentedStart =
      i > 0 &&
      leftEdges.length >= 3 &&
      line.xStart - bodyLeftX > medianFont * 0.65;

    if (isHeading) {
      flush();
      blocks.push({ type: 'heading', text: line.text });
      continue;
    }

    if ((bigGap || isIndentedStart) && buffer) {
      flush();
    }

    if (!buffer) {
      buffer = line.text;
    } else if (buffer.endsWith('-') && !buffer.endsWith(' -')) {
      buffer = buffer.slice(0, -1) + line.text;
    } else {
      buffer += ' ' + line.text;
    }
  }

  flush();
  return { blocks, hasBrokenUnicode };
}

export async function extractSmartReflowBlocks(
  doc: PDFDocumentProxy,
  pageNumber: number,
  repeatingPatterns: Set<string>
): Promise<ReflowBlock[]> {
  const res = await extractSmartReflow(doc, pageNumber, repeatingPatterns);
  return res.blocks;
}

export async function extractPdfOutline(doc: PDFDocumentProxy): Promise<PdfTocEntry[]> {
  try {
    const outline = await doc.getOutline();
    if (!outline || outline.length === 0) return [];
    const results: PdfTocEntry[] = [];
    let counter = 0;

    const walk = async (
      items: NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>,
      level: number
    ) => {
      for (const item of items) {
        let page = 1;
        try {
          const dest =
            typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
          if (Array.isArray(dest) && dest[0]) {
            const idx = await doc.getPageIndex(dest[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
            page = idx + 1;
          }
        } catch {
          page = 1;
        }

        if (item.title?.trim()) {
          results.push({
            id: `pdf-toc-${counter++}`,
            title: item.title.trim(),
            page,
            level,
          });
        }

        if (item.items && item.items.length > 0 && results.length < 300) {
          await walk(item.items, Math.min(3, level + 1));
        }
      }
    };

    await walk(outline, 1);
    return results;
  } catch {
    return [];
  }
}

export async function searchPdfDocument(
  doc: PDFDocumentProxy,
  query: string,
  signal?: AbortSignal
): Promise<PdfSearchMatch[]> {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];

  const matches: PdfSearchMatch[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    if (signal?.aborted) break;
    const lines = await extractRawLines(doc, p);
    const pageText = lines.map((l) => l.text).join(' ');
    const lower = pageText.toLowerCase();
    let fromIdx = 0;
    let countOnPage = 0;
    while (fromIdx < lower.length && countOnPage < 3) {
      const idx = lower.indexOf(needle, fromIdx);
      if (idx === -1) break;
      const start = Math.max(0, idx - 36);
      const end = Math.min(pageText.length, idx + needle.length + 46);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < pageText.length ? '…' : '';
      matches.push({
        page: p,
        snippet: `${prefix}${pageText.slice(start, end)}${suffix}`,
        matchIndex: matches.length,
      });
      countOnPage++;
      fromIdx = idx + needle.length;
      if (matches.length >= 60) return matches;
    }
  }
  return matches;
}
