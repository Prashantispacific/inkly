import { describe, expect, it } from 'vitest';
import {
  applyAdaptiveFilterToPixels,
  computeAutoCropBounds,
  isColorArtworkPixels,
  PALETTES,
} from '../engines/epaperCore';
import { displayToFullPageCoords, fullPageToDisplayCoords } from '../engines/epaperCanvas';

function createBuffer(width: number, height: number, fill: [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
  }
  return data;
}

describe('E-Paper Pixel Engine & Coordinate Math', () => {
  it('detects color artwork vs monochrome scan pages', () => {
    const mono = createBuffer(80, 80, [235, 232, 224]);
    expect(isColorArtworkPixels(mono, 80, 80)).toBe(false);

    const colorful = createBuffer(80, 80, [40, 140, 210]);
    expect(isColorArtworkPixels(colorful, 80, 80)).toBe(true);
  });

  it('preserves color artwork in smart mode while thresholding monochrome text to theme ink', () => {
    const cover = createBuffer(60, 60, [30, 130, 200]);
    const coverRes = applyAdaptiveFilterToPixels(cover, 60, 60, {
      theme: 'kindle',
      contrast: 1.4,
      epaperFilter: true,
      epaperColorMode: 'smart',
    });
    expect(coverRes.detectedColorArtwork).toBe(true);
    expect(coverRes.usedAdaptiveInk).toBe(false);
    // Blue channel remains dominant (not collapsed to grayscale)
    expect(cover[2]).toBeGreaterThan(cover[0] + 80);

    // Monochrome page with dark text block on gray paper
    const page = createBuffer(80, 80, [210, 210, 210]);
    for (let y = 25; y < 55; y++) {
      for (let x = 25; x < 55; x++) {
        const idx = (y * 80 + x) * 4;
        page[idx] = 20;
        page[idx + 1] = 20;
        page[idx + 2] = 20;
      }
    }
    const textRes = applyAdaptiveFilterToPixels(page, 80, 80, {
      theme: 'oled',
      contrast: 1.4,
      epaperFilter: true,
      epaperColorMode: 'smart',
    });
    expect(textRes.usedAdaptiveInk).toBe(true);
    // Background snaps toward OLED black [0,0,0], ink snaps toward warm OLED ink [229,225,216]
    expect(page[0]).toBeLessThan(20);
    const centerIdx = (40 * 80 + 40) * 4;
    expect(page[centerIdx]).toBeGreaterThan(PALETTES.oled.ink[0] - 40);
  });

  it('computes auto-crop bounds reliably even when adaptive filter is disabled', () => {
    const w = 120;
    const h = 120;
    const rawScan = createBuffer(w, h, [215, 208, 195]);
    for (let y = 35; y < 85; y++) {
      for (let x = 35; x < 85; x++) {
        const idx = (y * w + x) * 4;
        rawScan[idx] = 35;
        rawScan[idx + 1] = 32;
        rawScan[idx + 2] = 28;
      }
    }
    const bounds = computeAutoCropBounds(rawScan, w, h, 'kindle', false);
    expect(bounds).not.toBeNull();
    expect(bounds!.sx).toBeGreaterThan(20);
    expect(bounds!.sy).toBeGreaterThan(20);
    expect(bounds!.sw).toBeLessThan(70);
    expect(bounds!.sh).toBeLessThan(70);
  });

  it('round-trips spatial pin coordinates accurately across crop boxes', () => {
    const cropBox = { sx: 100, sy: 120, sw: 600, sh: 800, fullW: 800, fullH: 1040 };
    const full = displayToFullPageCoords(0.5, 0.25, cropBox);
    expect(full.x).toBeCloseTo(400 / 800, 4);
    expect(full.y).toBeCloseTo(320 / 1040, 4);

    const display = fullPageToDisplayCoords(full.x, full.y, cropBox);
    expect(display.x).toBeCloseTo(0.5, 4);
    expect(display.y).toBeCloseTo(0.25, 4);
  });
});
