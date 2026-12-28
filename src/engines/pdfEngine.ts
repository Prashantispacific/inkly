import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerCode from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import type { PDFDocumentProxy } from 'pdfjs-dist';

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

export async function loadPdfDocument(buffer: ArrayBuffer): Promise<PDFDocumentProxy> {
  ensurePdfWorker();
  // Pass a copy so PDF.js worker transfer does not detach caller's buffer if reused
  const data = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data });
  return await loadingTask.promise;
}

export async function detectPdfProfile(
  doc: PDFDocumentProxy
): Promise<{ isScanned: boolean; preferCanvas: boolean }> {
  const sampleCount = Math.min(6, doc.numPages);
  if (sampleCount === 0) return { isScanned: false, preferCanvas: false };

  let totalChars = 0;
  let hasIndicScript = false;

  for (let p = 1; p <= sampleCount; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if ('str' in item) {
        const s = item.str.trim();
        totalChars += s.length;
        if (/[\u0900-\u0D7F]/.test(s)) {
          hasIndicScript = true;
        }
      }
    }
  }

  const isScanned = totalChars / sampleCount < 20;
  return { isScanned, preferCanvas: isScanned || hasIndicScript };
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

interface RawLine {
  y: number;
  text: string;
  fontSize: number;
}

async function extractRawLines(doc: PDFDocumentProxy, pageNumber: number): Promise<RawLine[]> {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const lines: RawLine[] = [];

  for (const raw of content.items) {
    if (!('str' in raw)) continue;
    const str = raw.str.replace(/\u0000/g, '');
    if (!str.trim()) continue;
    const y = Math.round(raw.transform[5] / 3) * 3;
    const fontSize = Math.abs(raw.transform[0]) || Math.abs(raw.transform[3]) || 12;

    const existing = lines.find((l) => Math.abs(l.y - y) <= 4);
    if (existing) {
      existing.text += (existing.text.endsWith(' ') || str.startsWith(' ') ? '' : ' ') + str;
      existing.fontSize = Math.max(existing.fontSize, fontSize);
    } else {
      lines.push({ y, text: str, fontSize });
    }
  }

  lines.sort((a, b) => b.y - a.y);
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter((l) => l.text);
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

export async function extractSmartReflowBlocks(
  doc: PDFDocumentProxy,
  pageNumber: number,
  repeatingPatterns: Set<string>
): Promise<ReflowBlock[]> {
  const rawLines = await extractRawLines(doc, pageNumber);
  if (rawLines.length === 0) return [];

  // Strip repeating running headers/footers and standalone page numbers
  const filtered = rawLines.filter((line, idx) => {
    const isEdge = idx === 0 || idx === rawLines.length - 1;
    if (isEdge && /^\d{1,4}$/.test(line.text)) return false;
    const normalized = line.text.replace(/\d+/g, '#').trim();
    if (isEdge && repeatingPatterns.has(normalized)) return false;
    return true;
  });

  if (filtered.length === 0) return [];

  // Compute median font size & vertical gap
  const fontSizes = filtered.map((l) => l.fontSize).sort((a, b) => a - b);
  const medianFont = fontSizes[Math.floor(fontSizes.length / 2)] || 12;

  const gaps: number[] = [];
  for (let i = 1; i < filtered.length; i++) {
    gaps.push(Math.abs(filtered[i - 1].y - filtered[i].y));
  }
  gaps.sort((a, b) => a - b);
  const typicalGap = gaps[Math.floor(gaps.length / 2)] || medianFont * 1.4;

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
    const gap = i > 0 ? Math.abs(filtered[i - 1].y - line.y) : 0;
    const bigGap = i > 0 && gap > typicalGap * 1.45;

    if (isHeading) {
      flush();
      blocks.push({ type: 'heading', text: line.text });
      continue;
    }

    if (bigGap && buffer) {
      flush();
    }

    if (!buffer) {
      buffer = line.text;
    } else if (buffer.endsWith('-')) {
      buffer = buffer.slice(0, -1) + line.text;
    } else {
      buffer += ' ' + line.text;
    }
  }

  flush();
  return blocks;
}
