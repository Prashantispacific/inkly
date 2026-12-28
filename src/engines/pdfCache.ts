import type { ProcessedCanvasResult } from './epaperCanvas';
import type { ReflowResult } from './pdfEngine';

class LruMap<K, V> {
  private map = new Map<K, V>();
  constructor(private readonly maxSize: number) {}

  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

export class PdfPageCache {
  private rawPages = new LruMap<string, HTMLCanvasElement>(4);
  private processedPages = new LruMap<string, ProcessedCanvasResult>(5);
  private reflowPages = new LruMap<string, ReflowResult>(8);

  getRawPage(docId: string, page: number, targetWidth = 1500): HTMLCanvasElement | undefined {
    return this.rawPages.get(`${docId}:${page}:${targetWidth}`);
  }

  setRawPage(
    docId: string,
    page: number,
    canvas: HTMLCanvasElement,
    targetWidth = 1500
  ): void {
    this.rawPages.set(`${docId}:${page}:${targetWidth}`, canvas);
  }

  getProcessedPage(key: string): ProcessedCanvasResult | undefined {
    return this.processedPages.get(key);
  }

  setProcessedPage(key: string, result: ProcessedCanvasResult): void {
    this.processedPages.set(key, result);
  }

  getReflowPage(docId: string, page: number): ReflowResult | undefined {
    return this.reflowPages.get(`${docId}:${page}`);
  }

  setReflowPage(docId: string, page: number, result: ReflowResult): void {
    this.reflowPages.set(`${docId}:${page}`, result);
  }

  clear(): void {
    this.rawPages.clear();
    this.processedPages.clear();
    this.reflowPages.clear();
  }

  get stats() {
    return {
      raw: this.rawPages.size,
      processed: this.processedPages.size,
      reflow: this.reflowPages.size,
    };
  }
}
