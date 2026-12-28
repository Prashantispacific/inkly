import { describe, expect, it } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { PdfPageCache } from '../engines/pdfCache';
import {
  detectRepeatingHeadersFooters,
  extractPdfOutline,
  extractSmartReflow,
  searchPdfDocument,
} from '../engines/pdfEngine';

interface MockRun {
  str: string;
  x: number;
  y: number;
  w?: number;
  fontSize?: number;
}

function makeMockPdf(pages: MockRun[][], outline: unknown[] = []): PDFDocumentProxy {
  return {
    numPages: pages.length,
    getPage: async (pageNumber: number) => {
      const runs = pages[pageNumber - 1] || [];
      return {
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        getTextContent: async () => ({
          items: runs.map((r) => ({
            str: r.str,
            width: r.w ?? r.str.length * 6,
            transform: [r.fontSize ?? 12, 0, 0, r.fontSize ?? 12, r.x, r.y],
          })),
        }),
      };
    },
    getOutline: async () => outline,
    getDestination: async () => null,
    getPageIndex: async (ref: { pageIndex?: number }) => ref.pageIndex ?? 0,
  } as unknown as PDFDocumentProxy;
}

describe('PDF Cache & Smart Reflow Engine', () => {
  it('enforces bounded 5-page LRU eviction for processed pages and refreshes recency on hit', () => {
    const cache = new PdfPageCache();
    const dummy = () => ({
      canvas: {} as HTMLCanvasElement,
      cropBox: { sx: 0, sy: 0, sw: 100, sh: 100, fullW: 100, fullH: 100 },
      detectedColorArtwork: false,
    });

    for (let i = 1; i <= 5; i++) {
      cache.setProcessedPage(`p${i}`, dummy());
    }
    expect(cache.stats.processed).toBe(5);

    // Touch p1 so p2 becomes the oldest
    expect(cache.getProcessedPage('p1')).toBeDefined();
    cache.setProcessedPage('p6', dummy());

    expect(cache.stats.processed).toBe(5);
    expect(cache.getProcessedPage('p1')).toBeDefined();
    expect(cache.getProcessedPage('p2')).toBeUndefined();
  });

  it('orders out-of-order horizontal runs left-to-right and detects two-column reading order', async () => {
    const twoColRuns: MockRun[] = [
      // Left column (x ~ 50..220)
      { str: 'Left column line 1.', x: 50, y: 700, w: 120 },
      { str: 'Left column line 2.', x: 50, y: 682, w: 120 },
      { str: 'Left column line 3.', x: 50, y: 664, w: 120 },
      { str: 'Left column line 4.', x: 50, y: 646, w: 120 },
      { str: 'Left column line 5.', x: 50, y: 628, w: 120 },
      { str: 'Left column line 6.', x: 50, y: 610, w: 120 },
      // Right column (x ~ 340..500) with reversed fragments on first line
      { str: 'first.', x: 430, y: 700, w: 40 },
      { str: 'Right column', x: 340, y: 700, w: 80 },
      { str: 'Right column line 2.', x: 340, y: 682, w: 120 },
      { str: 'Right column line 3.', x: 340, y: 664, w: 120 },
      { str: 'Right column line 4.', x: 340, y: 646, w: 120 },
      { str: 'Right column line 5.', x: 340, y: 628, w: 120 },
      { str: 'Right column line 6.', x: 340, y: 610, w: 120 },
    ];

    const pdf = makeMockPdf([twoColRuns]);
    const res = await extractSmartReflow(pdf, 1, new Set());
    const joined = res.blocks.map((b) => b.text).join('\n');
    expect(res.hasBrokenUnicode).toBe(false);
    expect(joined.indexOf('Left column line 6.')).toBeLessThan(joined.indexOf('Right column first.'));
  });

  it('strips repeating headers/footers and flags broken Unicode glyphs', async () => {
    const pages: MockRun[][] = [1, 2, 3].map((p) => [
      { str: 'INKLY MONOGRAPH', x: 50, y: 760 },
      { str: `Chapter Heading`, x: 50, y: 700, fontSize: 18 },
      { str: `Body text on page ${p} with clean words.`, x: 50, y: 660 },
      { str: String(p), x: 300, y: 40 },
    ]);
    pages.push([
      { str: 'INKLY MONOGRAPH', x: 50, y: 760 },
      { str: 'Broken \uFFFD\uFFFD\uFFFD\uFFFD text sample', x: 50, y: 660 },
    ]);

    const pdf = makeMockPdf(pages, [
      { title: 'Chapter 1', dest: [{ pageIndex: 1 }], items: [] },
    ]);

    const headers = await detectRepeatingHeadersFooters(pdf);
    expect(headers.has('INKLY MONOGRAPH')).toBe(true);

    const p1 = await extractSmartReflow(pdf, 1, headers);
    expect(p1.blocks.map((b) => b.text).join(' ')).not.toContain('INKLY MONOGRAPH');
    expect(p1.blocks[0]).toEqual({ type: 'heading', text: 'Chapter Heading' });

    const p4 = await extractSmartReflow(pdf, 4, headers);
    expect(p4.hasBrokenUnicode).toBe(true);

    // Also ensure \u0000 (missing ToUnicode CMap glyphs) flags hasBrokenUnicode while stripping \u0000 from text
    const nullGlyphPdf = makeMockPdf([
      [{ str: 'Legacy \u0000\u0000\u0000\u0000 text', x: 50, y: 660 }],
    ]);
    const nullRes = await extractSmartReflow(nullGlyphPdf, 1, new Set());
    expect(nullRes.hasBrokenUnicode).toBe(true);
    expect(nullRes.blocks[0].text).not.toContain('\u0000');

    const hits = await searchPdfDocument(pdf, 'page 2');
    expect(hits).toHaveLength(1);
    expect(hits[0].page).toBe(2);

    const toc = await extractPdfOutline(pdf);
    expect(toc).toEqual([{ id: 'pdf-toc-0', title: 'Chapter 1', page: 2, level: 1 }]);
  });

  it('splits indented novel paragraphs cleanly in Smart Reflow even with uniform line spacing', async () => {
    const indentedRuns: MockRun[] = [
      { str: 'First paragraph continues from the previous page cleanly.', x: 72, y: 700, w: 320 },
      { str: 'And wraps to the end of its sentence.', x: 72, y: 684, w: 220 },
      { str: 'Second paragraph begins indented by 18pt on the very next line.', x: 90, y: 668, w: 300 },
      { str: 'Its continuation returns to the left margin at x=72.', x: 72, y: 652, w: 290 },
      { str: 'Third paragraph also starts indented cleanly.', x: 90, y: 636, w: 250 },
    ];
    const pdf = makeMockPdf([indentedRuns]);
    const res = await extractSmartReflow(pdf, 1, new Set());
    expect(res.blocks).toHaveLength(3);
    expect(res.blocks[0].text).toContain('First paragraph continues');
    expect(res.blocks[1].text).toContain('Second paragraph begins indented');
    expect(res.blocks[2].text).toContain('Third paragraph also starts indented');
  });
});
