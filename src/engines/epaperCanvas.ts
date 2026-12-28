import type { EpaperColorMode, ReaderTheme } from '../db/schema';
import {
  applyAdaptiveFilterToPixels,
  computeAutoCropBounds,
  type CropBounds,
} from './epaperCore';
import type { WorkerProcessRequest, WorkerProcessResponse } from '../workers/epaperWorker';

export interface EpaperProcessOptions {
  theme: ReaderTheme;
  contrast: number; // 1.0 - 2.2
  epaperFilter: boolean;
  epaperColorMode?: EpaperColorMode;
  autoCrop: boolean;
  splitSpread: boolean;
  spreadSide: 'left' | 'right';
}

export interface CropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  fullW: number;
  fullH: number;
}

export interface ProcessedCanvasResult {
  canvas: HTMLCanvasElement;
  cropBox: CropBox;
  detectedColorArtwork: boolean;
}

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingRequests = new Map<
  number,
  { resolve: (res: WorkerProcessResponse) => void; reject: (err: unknown) => void }
>();

function getEpaperWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/epaperWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (ev: MessageEvent<WorkerProcessResponse>) => {
        const entry = pendingRequests.get(ev.data.id);
        if (entry) {
          pendingRequests.delete(ev.data.id);
          entry.resolve(ev.data);
        }
      };
      workerInstance.onerror = (err) => {
        workerFailed = true;
        for (const [, entry] of pendingRequests) {
          entry.reject(err);
        }
        pendingRequests.clear();
        workerInstance = null;
      };
    } catch {
      workerFailed = true;
      return null;
    }
  }
  return workerInstance;
}

function cropCanvasByBounds(
  source: HTMLCanvasElement,
  bounds: CropBounds | null
): { canvas: HTMLCanvasElement; cropBox: CropBox } {
  const fullW = source.width;
  const fullH = source.height;
  if (!bounds) {
    return {
      canvas: source,
      cropBox: { sx: 0, sy: 0, sw: fullW, sh: fullH, fullW, fullH },
    };
  }
  const { sx, sy, sw, sh } = bounds;
  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  const cctx = cropped.getContext('2d');
  if (!cctx) {
    return {
      canvas: source,
      cropBox: { sx: 0, sy: 0, sw: fullW, sh: fullH, fullW, fullH },
    };
  }
  cctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  return {
    canvas: cropped,
    cropBox: { sx, sy, sw, sh, fullW, fullH },
  };
}

export function applyEpaperAdaptiveFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: Pick<EpaperProcessOptions, 'theme' | 'contrast' | 'epaperFilter' | 'epaperColorMode'>
): { detectedColorArtwork: boolean; usedAdaptiveInk: boolean } {
  const imageData = ctx.getImageData(0, 0, width, height);
  const res = applyAdaptiveFilterToPixels(imageData.data, width, height, {
    theme: options.theme,
    contrast: options.contrast,
    epaperFilter: options.epaperFilter,
    epaperColorMode: options.epaperColorMode ?? 'smart',
  });
  ctx.putImageData(imageData, 0, 0);
  return res;
}

export function autoCropCanvas(
  source: HTMLCanvasElement,
  theme: ReaderTheme,
  usedAdaptiveInk = true
): HTMLCanvasElement {
  const { width, height } = source;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;
  const data = ctx.getImageData(0, 0, width, height).data;
  const bounds = computeAutoCropBounds(data, width, height, theme, usedAdaptiveInk);
  return cropCanvasByBounds(source, bounds).canvas;
}

export function splitSpreadCanvas(
  source: HTMLCanvasElement,
  side: 'left' | 'right'
): HTMLCanvasElement {
  const halfW = Math.floor(source.width / 2);
  if (halfW < 40) return source;
  const sx = side === 'left' ? 0 : halfW;
  const out = document.createElement('canvas');
  out.width = halfW;
  out.height = source.height;
  const ctx = out.getContext('2d');
  if (!ctx) return source;
  ctx.drawImage(source, sx, 0, halfW, source.height, 0, 0, halfW, source.height);
  return out;
}

/**
 * Synchronous canvas pipeline (used as fallback & in unit tests).
 */
export function processCanvasPipeline(
  source: HTMLCanvasElement,
  options: EpaperProcessOptions
): ProcessedCanvasResult {
  const working = options.splitSpread
    ? splitSpreadCanvas(source, options.spreadSide)
    : source;

  const ctx = working.getContext('2d', { willReadFrequently: true });
  let detectedColorArtwork = false;
  let usedAdaptiveInk = false;

  if (ctx) {
    const res = applyEpaperAdaptiveFilter(ctx, working.width, working.height, options);
    detectedColorArtwork = res.detectedColorArtwork;
    usedAdaptiveInk = res.usedAdaptiveInk;
  }

  let bounds: CropBounds | null = null;
  if (options.autoCrop && ctx) {
    const data = ctx.getImageData(0, 0, working.width, working.height).data;
    bounds = computeAutoCropBounds(data, working.width, working.height, options.theme, usedAdaptiveInk);
  }

  const cropped = cropCanvasByBounds(working, bounds);
  return {
    canvas: cropped.canvas,
    cropBox: cropped.cropBox,
    detectedColorArtwork,
  };
}

/**
 * Off-thread Web Worker canvas pipeline with transparent fallback to sync processing.
 */
export async function processCanvasPipelineAsync(
  source: HTMLCanvasElement,
  options: EpaperProcessOptions,
  signal?: AbortSignal
): Promise<ProcessedCanvasResult> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const working = options.splitSpread
    ? splitSpreadCanvas(source, options.spreadSide)
    : source;

  const worker = getEpaperWorker();
  const ctx = working.getContext('2d', { willReadFrequently: true });
  if (!worker || !ctx) {
    return processCanvasPipeline(working, { ...options, splitSpread: false });
  }

  const imageData = ctx.getImageData(0, 0, working.width, working.height);
  const id = nextRequestId++;
  const req: WorkerProcessRequest = {
    id,
    width: working.width,
    height: working.height,
    buffer: imageData.data.buffer,
    options: {
      theme: options.theme,
      contrast: options.contrast,
      epaperFilter: options.epaperFilter,
      epaperColorMode: options.epaperColorMode ?? 'smart',
      autoCrop: options.autoCrop,
    },
  };

  try {
    const response = await new Promise<WorkerProcessResponse>((resolve, reject) => {
      const onAbort = () => {
        pendingRequests.delete(id);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      pendingRequests.set(id, {
        resolve: (res) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(res);
        },
        reject: (err) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });
      worker.postMessage(req, [req.buffer]);
    });

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const outPixels = new Uint8ClampedArray(response.buffer);
    const outData = new ImageData(outPixels, response.width, response.height);
    ctx.putImageData(outData, 0, 0);

    const cropped = cropCanvasByBounds(working, response.cropBounds);
    return {
      canvas: cropped.canvas,
      cropBox: cropped.cropBox,
      detectedColorArtwork: response.detectedColorArtwork,
    };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    return processCanvasPipeline(working, { ...options, splitSpread: false });
  }
}

/**
 * Converts normalized display pin coordinates (relative to the potentially cropped
 * page canvas) into uncropped full-page coordinates so toggling Auto-Crop never
 * shifts saved pins away from their anchored text.
 */
export function displayToFullPageCoords(
  dx: number,
  dy: number,
  cropBox: CropBox
): { x: number; y: number } {
  const x = (cropBox.sx + dx * cropBox.sw) / Math.max(1, cropBox.fullW);
  const y = (cropBox.sy + dy * cropBox.sh) / Math.max(1, cropBox.fullH);
  return {
    x: Math.min(0.99, Math.max(0.01, x)),
    y: Math.min(0.99, Math.max(0.01, y)),
  };
}

export function fullPageToDisplayCoords(
  nx: number,
  ny: number,
  cropBox: CropBox
): { x: number; y: number } {
  const dx = (nx * cropBox.fullW - cropBox.sx) / Math.max(1, cropBox.sw);
  const dy = (ny * cropBox.fullH - cropBox.sy) / Math.max(1, cropBox.sh);
  return {
    x: Math.min(0.98, Math.max(0.02, dx)),
    y: Math.min(0.98, Math.max(0.02, dy)),
  };
}

export async function rotateImageBlob(
  rawBlob: Blob,
  degrees: 0 | 90 | 180 | 270
): Promise<Blob> {
  if (degrees === 0) return rawBlob;
  const url = URL.createObjectURL(rawBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image for rotation'));
      el.src = url;
    });
    const swap = degrees === 90 || degrees === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? img.naturalHeight : img.naturalWidth;
    canvas.height = swap ? img.naturalWidth : img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawBlob;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Rotation encode failed'))),
        'image/webp',
        0.9
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Cleans a raw camera/upload image Blob into a crisp E-Paper WebP/JPEG Blob
 * for Physical Book Capture storage.
 */
export async function processCaptureBlob(
  rawBlob: Blob,
  contrast = 1.45,
  autoCrop = true,
  epaperFilter = true,
  rotation: 0 | 90 | 180 | 270 = 0
): Promise<{ blob: Blob; width: number; height: number }> {
  const orientedBlob = rotation === 0 ? rawBlob : await rotateImageBlob(rawBlob, rotation);
  const url = URL.createObjectURL(orientedBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode captured image'));
      el.src = url;
    });

    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.drawImage(img, 0, 0, w, h);

    const processed = await processCanvasPipelineAsync(canvas, {
      theme: 'kindle',
      contrast,
      epaperFilter,
      epaperColorMode: 'smart',
      autoCrop,
      splitSpread: false,
      spreadSide: 'left',
    });

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      processed.canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))),
        'image/webp',
        0.86
      );
    });

    return {
      blob: outBlob,
      width: processed.canvas.width,
      height: processed.canvas.height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
