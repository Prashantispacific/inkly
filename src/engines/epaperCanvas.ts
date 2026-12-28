import type { ReaderTheme } from '../db/schema';

export interface EpaperProcessOptions {
  theme: ReaderTheme;
  contrast: number; // 1.0 - 2.2
  epaperFilter: boolean; // True = adaptive threshold & paper tint
  autoCrop: boolean;
  splitSpread: boolean;
  spreadSide: 'left' | 'right';
}

interface Palette {
  paper: [number, number, number];
  ink: [number, number, number];
}

const PALETTES: Record<ReaderTheme, Palette> = {
  kindle: { paper: [244, 241, 234], ink: [34, 34, 34] },
  sepia: { paper: [237, 227, 210], ink: [43, 35, 24] },
  oled: { paper: [0, 0, 0], ink: [229, 225, 216] },
};

/**
 * Computes an integral image over grayscale luminance values and applies
 * a soft Bradley-Roth local adaptive threshold, then maps paper/ink to
 * the active Inkly E-Paper palette (#F4F1EA, Sepia, or OLED).
 */
export function applyEpaperAdaptiveFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: Pick<EpaperProcessOptions, 'theme' | 'contrast' | 'epaperFilter'>
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const palette = PALETTES[options.theme];
  const pixelCount = width * height;

  if (!options.epaperFilter) {
    // Still honor OLED inversion if requested on raw scans
    if (options.theme === 'oled') {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255 - data[i];
        data[i + 1] = 255 - data[i + 1];
        data[i + 2] = 255 - data[i + 2];
      }
      ctx.putImageData(imageData, 0, 0);
    }
    return;
  }

  // 1. Grayscale luminance array
  const lum = new Uint8Array(pixelCount);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lum[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }

  // 2. Integral image (1-indexed padded or direct row-prefix)
  const integral = new Int32Array(pixelCount);
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      rowSum += lum[rowOffset + x];
      integral[rowOffset + x] = (y > 0 ? integral[(y - 1) * width + x] : 0) + rowSum;
    }
  }

  // Adaptive window radius proportional to image width (~1/28 of width, clamped)
  const radius = Math.max(8, Math.min(32, Math.round(width / 32)));
  // Higher contrast lowers threshold sensitivity so faint text sharpens cleanly
  const gain = Math.max(1.0, Math.min(2.4, options.contrast));
  const localRatio = 0.88 - (gain - 1.0) * 0.04; // ~0.83 to 0.88 of local mean
  const softness = Math.max(10, 44 - (gain - 1.0) * 20);

  const [pr, pg, pb] = palette.paper;
  const [ir, ig, ib] = palette.ink;

  for (let y = 0; y < height; y++) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(height - 1, y + radius);
    const rowOffset = y * width;

    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(width - 1, x + radius);
      const area = (x2 - x1 + 1) * (y2 - y1 + 1);

      const br = integral[y2 * width + x2];
      const bl = x1 > 0 ? integral[y2 * width + (x1 - 1)] : 0;
      const tr = y1 > 0 ? integral[(y1 - 1) * width + x2] : 0;
      const tl = x1 > 0 && y1 > 0 ? integral[(y1 - 1) * width + (x1 - 1)] : 0;

      const localMean = (br - bl - tr + tl) / area;
      const pixelLum = lum[rowOffset + x];

      // Compare against local threshold & global dark protection
      const cutoff = Math.min(localMean * localRatio, 232);
      // t = 0 -> paper, t = 1 -> full ink
      let inkWeight = (cutoff - pixelLum + softness * 0.35) / softness;
      if (pixelLum < 72) inkWeight = Math.max(inkWeight, 0.92);
      if (pixelLum > 240 && localMean > 220) inkWeight = 0;

      inkWeight = inkWeight < 0 ? 0 : inkWeight > 1 ? 1 : inkWeight;

      const idx = (rowOffset + x) * 4;
      data[idx] = Math.round(pr + (ir - pr) * inkWeight);
      data[idx + 1] = Math.round(pg + (ig - pg) * inkWeight);
      data[idx + 2] = Math.round(pb + (ib - pb) * inkWeight);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

/**
 * Finds the ink bounding box of a processed canvas and returns a cropped canvas
 * with clean outer margin trimming.
 */
export function autoCropCanvas(source: HTMLCanvasElement, theme: ReaderTheme): HTMLCanvasElement {
  const { width, height } = source;
  if (width < 40 || height < 40) return source;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;

  const data = ctx.getImageData(0, 0, width, height).data;
  const [pr, pg, pb] = PALETTES[theme].paper;
  const isOled = theme === 'oled';

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let inkPixels = 0;

  // Step by 2px for speed
  for (let y = 4; y < height - 4; y += 2) {
    for (let x = 4; x < width - 4; x += 2) {
      const idx = (y * width + x) * 4;
      const dr = Math.abs(data[idx] - pr);
      const dg = Math.abs(data[idx + 1] - pg);
      const db = Math.abs(data[idx + 2] - pb);
      const diff = dr + dg + db;
      const threshold = isOled ? 75 : 55;
      if (diff > threshold) {
        inkPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (inkPixels < 25 || maxX <= minX || maxY <= minY) return source;

  const padX = Math.round(width * 0.025);
  const padY = Math.round(height * 0.025);
  const sx = Math.max(0, minX - padX);
  const sy = Math.max(0, minY - padY);
  const sw = Math.min(width - sx, maxX - minX + padX * 2);
  const sh = Math.min(height - sy, maxY - minY + padY * 2);

  // Skip crop if virtually full page already
  if (sw > width * 0.94 && sh > height * 0.94) return source;

  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  const cctx = cropped.getContext('2d');
  if (!cctx) return source;
  cctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropped;
}

/**
 * Slices a double-page spread canvas into its Left or Right half.
 */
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

export function processCanvasPipeline(
  source: HTMLCanvasElement,
  options: EpaperProcessOptions
): HTMLCanvasElement {
  let working = source;
  if (options.splitSpread) {
    working = splitSpreadCanvas(working, options.spreadSide);
  }
  const ctx = working.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    applyEpaperAdaptiveFilter(ctx, working.width, working.height, options);
  }
  if (options.autoCrop) {
    working = autoCropCanvas(working, options.theme);
  }
  return working;
}

/**
 * Cleans a raw camera/upload image Blob into a crisp E-Paper WebP/JPEG Blob
 * for Physical Book Capture storage.
 */
export async function processCaptureBlob(
  rawBlob: Blob,
  contrast = 1.45,
  autoCrop = true
): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(rawBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode captured image'));
      el.src = url;
    });

    // Cap max dimension at 1800px to keep mobile RAM & storage snappy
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

    const processed = processCanvasPipeline(canvas, {
      theme: 'kindle',
      contrast,
      epaperFilter: true,
      autoCrop,
      splitSpread: false,
      spreadSide: 'left',
    });

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      processed.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))),
        'image/webp',
        0.86
      );
    });

    return { blob: outBlob, width: processed.width, height: processed.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
