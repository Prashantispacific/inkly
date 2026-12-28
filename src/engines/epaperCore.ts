import type { EpaperColorMode, ReaderTheme } from '../db/schema';

export interface Palette {
  paper: [number, number, number];
  ink: [number, number, number];
}

export const PALETTES: Record<ReaderTheme, Palette> = {
  kindle: { paper: [244, 241, 234], ink: [34, 34, 34] },
  sepia: { paper: [237, 227, 210], ink: [43, 35, 24] },
  oled: { paper: [0, 0, 0], ink: [229, 225, 216] },
};

export interface PixelFilterOptions {
  theme: ReaderTheme;
  contrast: number;
  epaperFilter: boolean;
  epaperColorMode: EpaperColorMode;
}

export interface CropBounds {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Samples pixel saturation across the page to distinguish rich color artwork/covers
 * from monochrome text pages and mildly yellowed scans.
 */
export function isColorArtworkPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const step = Math.max(2, Math.round(Math.min(width, height) / 180));
  let sampled = 0;
  let colorful = 0;

  for (let y = 0; y < height; y += step) {
    const row = y * width;
    for (let x = 0; x < width; x += step) {
      const idx = (row + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
      sampled++;
      if (maxC - minC > 40) {
        colorful++;
      }
    }
  }

  return sampled > 0 && colorful / sampled > 0.06;
}

/**
 * Applies adaptive Bradley-Roth integral-image thresholding or color-preserving
 * e-paper tone mapping directly onto an RGBA pixel buffer.
 */
export function applyAdaptiveFilterToPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: PixelFilterOptions
): { detectedColorArtwork: boolean; usedAdaptiveInk: boolean } {
  const palette = PALETTES[options.theme];
  const colorMode = options.epaperColorMode || 'smart';

  if (!options.epaperFilter || colorMode === 'original') {
    if (options.theme === 'oled') {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255 - data[i];
        data[i + 1] = 255 - data[i + 1];
        data[i + 2] = 255 - data[i + 2];
      }
    }
    return { detectedColorArtwork: false, usedAdaptiveInk: false };
  }

  const detectedColor =
    colorMode === 'smart' && isColorArtworkPixels(data, width, height);

  if (detectedColor) {
    // Preserve color artwork gently tinted/dimmed for the active paper surface
    const [pr, pg, pb] = palette.paper;
    if (options.theme === 'oled') {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = Math.round(data[i] * 0.82);
        data[i + 1] = Math.round(data[i + 1] * 0.82);
        data[i + 2] = Math.round(data[i + 2] * 0.82);
      }
    } else {
      const tintMix = options.theme === 'sepia' ? 0.12 : 0.06;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = Math.round(data[i] * (1 - tintMix) + pr * tintMix);
        data[i + 1] = Math.round(data[i + 1] * (1 - tintMix) + pg * tintMix);
        data[i + 2] = Math.round(data[i + 2] * (1 - tintMix) + pb * tintMix);
      }
    }
    return { detectedColorArtwork: true, usedAdaptiveInk: false };
  }

  const pixelCount = width * height;
  const lum = new Uint8Array(pixelCount);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lum[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }

  const integral = new Uint32Array(pixelCount);
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      rowSum += lum[rowOffset + x];
      integral[rowOffset + x] = (y > 0 ? integral[(y - 1) * width + x] : 0) + rowSum;
    }
  }

  const radius = Math.max(8, Math.min(32, Math.round(width / 32)));
  const gain = Math.max(1.0, Math.min(2.4, options.contrast));
  const localRatio = 0.88 - (gain - 1.0) * 0.04;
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

      const cutoff = Math.min(localMean * localRatio, 232);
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

  return { detectedColorArtwork: false, usedAdaptiveInk: true };
}

function estimateBorderRgb(
  data: Uint8ClampedArray,
  width: number,
  height: number
): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const stepX = Math.max(2, Math.floor(width / 40));
  const stepY = Math.max(2, Math.floor(height / 40));

  const pushAt = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    rs.push(data[idx]);
    gs.push(data[idx + 1]);
    bs.push(data[idx + 2]);
  };

  for (let x = 2; x < width - 2; x += stepX) {
    pushAt(x, 2);
    pushAt(x, height - 3);
  }
  for (let y = 2; y < height - 2; y += stepY) {
    pushAt(2, y);
    pushAt(width - 3, y);
  }

  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid] ?? 244, gs[mid] ?? 241, bs[mid] ?? 234];
}

/**
 * Estimates background border tone directly from the image edges and returns
 * the trimmed ink bounding box, working reliably even when adaptive filter is off.
 */
export function computeAutoCropBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  theme: ReaderTheme,
  usedAdaptiveInk: boolean
): CropBounds | null {
  if (width < 40 || height < 40) return null;

  const [br, bg, bb] = usedAdaptiveInk
    ? PALETTES[theme].paper
    : estimateBorderRgb(data, width, height);

  const threshold = usedAdaptiveInk ? (theme === 'oled' ? 75 : 55) : 64;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let inkPixels = 0;

  for (let y = 4; y < height - 4; y += 2) {
    const row = y * width;
    for (let x = 4; x < width - 4; x += 2) {
      const idx = (row + x) * 4;
      const diff =
        Math.abs(data[idx] - br) +
        Math.abs(data[idx + 1] - bg) +
        Math.abs(data[idx + 2] - bb);
      if (diff > threshold) {
        inkPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (inkPixels < 25 || maxX <= minX || maxY <= minY) return null;

  const padX = Math.round(width * 0.03);
  const padY = Math.round(height * 0.032);
  const sx = Math.max(0, minX - padX);
  const sy = Math.max(0, minY - padY);
  const sw = Math.min(width - sx, maxX - minX + padX * 2);
  const sh = Math.min(height - sy, maxY - minY + padY * 2);

  if (sw > width * 0.94 && sh > height * 0.94) return null;
  return { sx, sy, sw, sh };
}
