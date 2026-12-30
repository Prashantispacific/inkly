import { expect, test, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Generates a valid uncompressed/deflated RGB PNG buffer in pure Node without extra deps
 * so Physical Book Capture E2E tests can upload real decodable image files.
 */
function buildTestPngBuffer(
  width: number,
  height: number,
  bg: [number, number, number],
  fg: [number, number, number]
): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * rowStride;
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const isInk =
        x > width * 0.2 &&
        x < width * 0.8 &&
        y > height * 0.25 &&
        y < height * 0.75 &&
        y % 18 < 6;
      const [r, g, b] = isInk ? fg : bg;
      const px = rowOff + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildTestWavBuffer(durationSec = 24): Buffer {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSec;
  const buffer = Buffer.alloc(44 + numSamples * 2);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(numSamples * 2, 40);
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 4000);
    buffer.writeInt16LE(val, 44 + i * 2);
  }
  return buffer;
}

function attachErrorGuards(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (text.includes('youtube') || text.includes('ytimg') || text.includes('ERR_NAME_NOT_RESOLVED')) {
        return;
      }
      errors.push(`console.error: ${text}`);
    }
  });
  return errors;
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > window.innerWidth + 1;
  });
  expect(overflow).toBe(false);
}

test.describe('Inkly End-to-End Verification', () => {
  test('1. Library shelf curated books, non-respawn delete, edit metadata, sort/view, and global themes', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    await page.goto('/');

    // Wait for all 6 curated books to appear
    await expect(page.getByText('The Problems of Philosophy').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Communism: Theory, History, and Critical Perspectives').first()).toBeVisible();
    await expect(page.getByText('6 items')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Switch global theme to OLED Night and verify dark background & data attribute
    await page.getByRole('radio', { name: 'OLED' }).click();
    await expect(page.locator('[data-inkly-theme="oled"]').first()).toBeVisible();
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe('rgb(0, 0, 0)');
    await page.getByRole('radio', { name: 'E-Paper' }).click();

    // Edit metadata via touch-friendly menu
    await page.getByRole('button', { name: /Actions for The Problems of Philosophy/i }).click();
    await page.getByRole('button', { name: /Edit Details & Shelves/i }).click();
    const titleInput = page.locator('form input[required]');
    await titleInput.fill('Problems of Philosophy Revised');
    await page.getByRole('button', { name: 'Save Details' }).click();
    await expect(page.getByText('Problems of Philosophy Revised').first()).toBeVisible();

    // Sort & Compact List view toggle
    await page.getByLabel('Sort library').selectOption('title');
    await page.getByRole('button', { name: 'Compact list view' }).click();
    await expect(page.getByText('Problems of Philosophy Revised').first()).toBeVisible();
    await page.getByRole('button', { name: 'Grid view' }).click();

    // Delete a curated book and reload -> MUST NOT respawn
    await page.getByRole('button', { name: /Actions for Problems of Philosophy Revised/i }).click();
    await page.getByRole('button', { name: /Remove from Library/i }).click();
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('5 items')).toBeVisible();

    await page.reload();
    await expect(page.getByText('Relativity: The Special and General Theory').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('5 items')).toBeVisible();

    // Restore Starter Books + clear cache from BackupModal
    await page.locator('#open-backup-modal-btn').click();
    await page.getByRole('button', { name: 'Restore Books' }).click();
    await expect(page.getByText(/Restored missing starter books/i)).toBeVisible();
    await page.getByRole('button', { name: 'Close backup dialog' }).click();
    await expect(page.getByText('6 items')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('2. PDF E-Paper Canvas (color cover preservation, spatial pins, bookmark toggle, OLED theme, zoom pan & Smart Reflow)', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    await page.goto('/');
    await expect(page.getByText('दीवार में एक खिड़की रहती थी').first()).toBeVisible({ timeout: 20_000 });

    // Open Deewar PDF (starts cleanly on p. 1)
    await page.getByText('दीवार में एक खिड़की रहती थी').first().click();
    await expect(page.locator('#reader-page-indicator')).toContainText('p. 1 / 149', {
      timeout: 20_000,
    });
    await expect(page.locator('[data-testid="reader-page-canvas"]')).toBeVisible();

    // Wait for page 1 color cover render
    await page.waitForTimeout(900);
    await assertNoHorizontalOverflow(page);

    const hasColorPixels = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="reader-page-canvas"]') as HTMLCanvasElement | null;
      if (!c || c.width < 50) return false;
      const ctx = c.getContext('2d');
      if (!ctx) return false;
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let colorful = 0;
      for (let i = 0; i < data.length; i += 40) {
        const diff = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
        if (diff > 45) colorful++;
      }
      return colorful > 20;
    });
    expect(hasColorPixels).toBe(true);

    // Jump to p. 7 and test Bookmark toggle (ON then OFF then ON)
    await page.locator('#reader-page-indicator').click();
    await page.getByLabel('Jump to page number').fill('7');
    await page.getByLabel('Jump to page number').press('Enter');
    await expect(page.locator('#reader-page-indicator')).toContainText('p. 7 / 149');

    await page.locator('#reader-bookmark-btn').click();
    await expect(page.getByText(/Bookmarked p\. 7/i)).toBeVisible();
    await page.locator('#reader-bookmark-btn').click();
    await expect(page.getByText(/Removed bookmark p\. 7/i)).toBeVisible();
    await page.locator('#reader-bookmark-btn').click();
    await expect(page.getByText(/Bookmarked p\. 7/i)).toBeVisible();
    expect((await page.locator('#reader-notes-btn').textContent())?.trim()).toBe('1');

    // Place a Spatial Pin via Pin mode
    await page.locator('#reader-pin-mode-btn').click();
    await expect(page.getByText(/Tap anywhere on the page/i)).toBeVisible();
    const canvasBox = await page.locator('[data-testid="reader-page-canvas"]').boundingBox();
    expect(canvasBox).not.toBeNull();
    await page.mouse.click(canvasBox!.x + canvasBox!.width * 0.6, canvasBox!.y + canvasBox!.height * 0.45);
    await expect(page.getByPlaceholder(/Write a margin note/i)).toBeVisible();
    await page.getByPlaceholder(/Write a margin note/i).fill('E2E Spatial Pin Note');
    await page.getByRole('button', { name: 'Anchor Note' }).click();
    await page.getByLabel('Close notes').click();
    await expect(page.locator('[data-pin-dot="true"]').first()).toBeVisible();

    // Toggle Highlighter Pen and drag across page to draw a persistent highlight strip
    await page.locator('#reader-highlighter-btn').click();
    await expect(page.getByRole('button', { name: 'Select Sage highlighter' })).toBeVisible();
    await page.getByRole('button', { name: 'Select Sage highlighter' }).click();
    const hlBox = await page.locator('[data-testid="reader-page-surface"]').boundingBox();
    expect(hlBox).not.toBeNull();
    await page.mouse.move(hlBox!.x + hlBox!.width * 0.2, hlBox!.y + hlBox!.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(hlBox!.x + hlBox!.width * 0.72, hlBox!.y + hlBox!.height * 0.36);
    await page.mouse.up();
    await expect(page.locator('[data-rect-hl="true"]').first()).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();

    // Open Settings -> Switch to OLED Night -> verify Settings modal inherits dark OLED theme
    await page.locator('#reader-settings-btn').click();
    await page.getByRole('button', { name: 'OLED Night' }).click();
    const settingsCardBg = await page.getByText('Reader Memory').evaluate((el) => {
      const sheet = el.closest('.rounded-t-2xl, .sm\\:rounded-2xl');
      return sheet ? getComputedStyle(sheet).backgroundColor : '';
    });
    expect(settingsCardBg).toBe('rgb(22, 22, 20)');

    // Switch PDF to Smart Reflow -> confirm legacy Unicode warning banner & switch back
    await page.getByRole('button', { name: 'Smart Reflow' }).click();
    await page.getByLabel('Close settings').click();
    await expect(page.getByText(/Legacy font encoding detected/i)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Switch to E-Paper Canvas' }).click();
    await expect(page.locator('[data-testid="reader-page-canvas"]')).toBeVisible();

    // Quick 1-tap theme cycle button in header switches cleanly without getting stuck
    await page.locator('#reader-theme-btn').click();
    await expect(page.locator('[data-inkly-theme="kindle"]').first()).toBeVisible();
    await page.locator('#reader-theme-btn').click();
    await expect(page.locator('[data-inkly-theme="sepia"]').first()).toBeVisible();
    await page.locator('#reader-theme-btn').click();
    await expect(page.locator('[data-inkly-theme="oled"]').first()).toBeVisible();

    // Verify proportional zooming (100% -> 130% -> reset to 100%) without outer page overflow
    const baseCanvasBox = await page.locator('[data-testid="reader-page-canvas"]').boundingBox();
    expect(baseCanvasBox).not.toBeNull();
    await page.locator('#reader-footer-zoom-in').click();
    await page.locator('#reader-footer-zoom-in').click();
    await expect(page.locator('#reader-zoom-reset-btn')).toContainText('130%');
    const zoomedCanvasBox = await page.locator('[data-testid="reader-page-canvas"]').boundingBox();
    expect(zoomedCanvasBox).not.toBeNull();
    expect(zoomedCanvasBox!.width / baseCanvasBox!.width).toBeGreaterThan(1.22);
    expect(zoomedCanvasBox!.width / baseCanvasBox!.width).toBeLessThan(1.42);
    await assertNoHorizontalOverflow(page);

    // Reset zoom cleanly back to 100%
    await page.locator('#reader-zoom-reset-btn').click();
    await expect(page.locator('#reader-zoom-reset-btn')).toContainText('100%');

    // Double-click zooms cleanly to 175% without accidentally hiding chrome
    const dblBox = await page.locator('[data-testid="reader-page-canvas"]').boundingBox();
    expect(dblBox).not.toBeNull();
    await page.mouse.dblclick(dblBox!.x + dblBox!.width * 0.5, dblBox!.y + dblBox!.height * 0.45);
    await expect(page.locator('#reader-zoom-reset-btn')).toContainText('175%');
    await expect(page.locator('#reader-page-indicator')).toBeVisible();
    await page.locator('#reader-zoom-reset-btn').click();
    await expect(page.locator('#reader-zoom-reset-btn')).toContainText('100%');

    // Toggle immersive reading mode via center tap
    const resetCanvasBox = await page.locator('[data-testid="reader-page-canvas"]').boundingBox();
    await page.mouse.click(
      resetCanvasBox!.x + resetCanvasBox!.width * 0.5,
      resetCanvasBox!.y + resetCanvasBox!.height * 0.5
    );
    await expect(page.getByRole('button', { name: 'Show reading controls' })).toBeVisible();
    await page.getByRole('button', { name: 'Show reading controls' }).click();
    await expect(page.locator('#reader-page-indicator')).toBeVisible();

    // Verify Relativity diagrams load offline inside Sandboxed HTML & TOC/Search work
    await page.getByLabel('Back to library').click();
    await page.getByText('Relativity: The Special and General Theory').first().click();
    const relFrame = page.frameLocator('iframe[title="Relativity: The Special and General Theory"]');
    await expect(relFrame.locator('img').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('#reader-search-btn').click();
    await page.getByPlaceholder('Search words in this book...').fill('Lorentz');
    await expect(page.getByText(/Lorentz/i).first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('3. Markdown & Sandboxed HTML parity: highlights across inline tags, clickable marks, scroll restore & live iframe CSS', async ({
    page,
    }, testInfo) => {
    const errors = attachErrorGuards(page);
    const mdPath = path.join(testInfo.outputDir, 'e2e-journal.md');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    fs.writeFileSync(
      mdPath,
      '# Philosophy Journal\n\nReason tests *everyday assumptions* calmly.\n\n## Core Questions\n\nKnowledge begins in wonder.\n'
    );

    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    // Import and open Markdown file
    await page.locator('#open-add-modal-btn').click();
    await page.getByTestId('add-file-input').setInputFiles(mdPath);
    await expect(page.locator('article.inkly-prose')).toBeVisible({ timeout: 15_000 });
    await assertNoHorizontalOverflow(page);

    // Highlight text in Markdown & verify mark click opens NoteSheet
    await page.evaluate(() => {
      const p = document.querySelector('article.inkly-prose p');
      if (!p || !p.firstChild) return;
      const range = document.createRange();
      range.setStart(p.firstChild, 0);
      range.setEnd(p.firstChild, Math.min(12, p.firstChild.textContent?.length || 0));
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await expect(page.getByRole('button', { name: /Highlight & Anchor Note/i })).toBeVisible();
    await page.getByRole('button', { name: 'Highlight Sky' }).click();
    await expect(page.locator('article.inkly-prose mark.inkly-highlight[data-hl-color="blue"]').first()).toBeVisible();
    await page.locator('article.inkly-prose mark.inkly-highlight').first().click();
    await expect(page.getByLabel('Book notes')).toBeVisible();
    await page.getByPlaceholder(/Write a margin note/i).fill('MD highlight insight');
    await page.getByRole('button', { name: 'Anchor Note' }).click();
    await page.getByLabel('Close notes').click();

    const existingMark = page.locator('article.inkly-prose mark.inkly-highlight').first();
    await expect(existingMark).toBeVisible();
    await existingMark.click();
    await expect(page.getByLabel('Book notes')).toBeVisible();
    await page.getByLabel('Close notes').click();

    // Test TOC drawer in Markdown
    await page.locator('#reader-toc-btn').click();
    const tocHeadingBtn = page.getByRole('button', { name: 'Core Questions' });
    await expect(tocHeadingBtn).toBeVisible();
    await tocHeadingBtn.click();

    // Open curated Communism HTML book
    await page.getByLabel('Back to library').click();
    await page.getByText('Communism: Theory, History, and Critical Perspectives').first().click();
    const frameLocator = page.frameLocator(
      'iframe[title="Communism: Theory, History, and Critical Perspectives"]'
    );
    await expect(frameLocator.locator('h1')).toContainText('Communism');

    // Scroll inside HTML iframe, change settings -> scroll position MUST be preserved
    const frameHandle = await page
      .locator('iframe[title="Communism: Theory, History, and Critical Perspectives"]')
      .elementHandle();
    const frame = await frameHandle?.contentFrame();
    expect(frame).not.toBeNull();

    await frame!.evaluate(() => window.scrollTo(0, 140));
    await page.waitForTimeout(200);
    await page.locator('#reader-settings-btn').click();
    await page.getByRole('button', { name: 'Sepia' }).click();
    await page.getByLabel('Close settings').click();
    await page.waitForTimeout(150);

    const scrollAfterSettings = await frame!.evaluate(() => window.scrollY);
    expect(scrollAfterSettings).toBeGreaterThan(50);

    // Select text inside iframe -> Highlight & Anchor Note -> mark renders inside HTML iframe!
    await frame!.evaluate(() => {
      const p = document.querySelector('blockquote') || document.querySelector('p');
      if (!p || !p.firstChild) return;
      const range = document.createRange();
      range.setStart(p.firstChild, 0);
      range.setEnd(p.firstChild, Math.min(20, p.firstChild.textContent?.length || 0));
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    await expect(page.getByRole('button', { name: /Highlight & Anchor Note/i })).toBeVisible();
    await page.getByRole('button', { name: /Highlight & Anchor Note/i }).click();
    await page.getByPlaceholder(/Write a margin note/i).fill('HTML sandbox highlight test');
    await page.getByRole('button', { name: 'Anchor Note' }).click();
    await page.getByLabel('Close notes').click();

    await expect(frameLocator.locator('mark.inkly-highlight').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('4. Physical Book Capture: import photos, rotate 90deg, reorder, contrast re-process, save & read', async ({
    page,
    }, testInfo) => {
    const errors = attachErrorGuards(page);
    const tmpDir = testInfo.outputDir;
    fs.mkdirSync(tmpDir, { recursive: true });
    const img1Path = path.join(tmpDir, 'scan-page-1.png');
    const img2Path = path.join(tmpDir, 'scan-page-2.png');
    fs.writeFileSync(img1Path, buildTestPngBuffer(320, 420, [232, 226, 212], [28, 26, 24]));
    fs.writeFileSync(img2Path, buildTestPngBuffer(320, 420, [236, 232, 220], [32, 30, 28]));

    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    await page.locator('#quick-capture-btn').click();
    await page.getByPlaceholder(/Bhartiya Darshan/i).fill('E2E Captured Monograph');
    await page.getByTestId('capture-file-input').setInputFiles([img1Path, img2Path]);

    await expect(page.getByText('Captured Pages (2)')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Rotate 90°' }).first().click();
    await page.getByRole('button', { name: 'Move later' }).first().click();
    await page.getByRole('button', { name: /Toggle Before/i }).first().click().catch(() => undefined);

    await page.locator('#capture-save-btn').click();
    await expect(page.locator('#reader-page-indicator')).toContainText('p. 1 / 2', {
      timeout: 15_000,
    });
    await expect(page.locator('[data-testid="reader-page-canvas"]')).toBeVisible();
    await page.locator('#reader-next-page-btn').click();
    await expect(page.locator('#reader-page-indicator')).toContainText('p. 2 / 2');

    expect(errors).toEqual([]);
  });

  test('5. Audio, Persistent Mini-Player, YouTube non-reloading seek & -15s notes', async ({
    page,
    }, testInfo) => {
    const errors = attachErrorGuards(page);
    const wavPath = path.join(testInfo.outputDir, 'lecture-sample.wav');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    fs.writeFileSync(wavPath, buildTestWavBuffer(24));

    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    // Add Audio item via AddModal and advance playback position
    await page.locator('#open-add-modal-btn').click();
    await page.getByTestId('add-file-input').setInputFiles(wavPath);
    await expect(page.getByText(/Timestamped Marginalia/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('header')).toContainText('00:24');

    const seekInput = page.getByLabel('Audio seekbar');
    await seekInput.fill('16');
    await seekInput.dispatchEvent('change');
    await expect(page.locator('header')).toContainText(/00:1[6-8]/);

    // Return to Shelf -> Mini-Player remains mounted without jumping backward
    await page.getByLabel('Back to library').click();
    await expect(page.getByLabel('Audio progress')).toBeVisible();

    // Open a book while Mini-Player stays active and drop a quick -15s note from mini-player
    await page.getByText('The Problems of Philosophy').first().click();
    await expect(page.getByLabel('Audio progress')).toBeVisible();
    await page.locator('button[title="Note Here (-15s)"]').click();
    await page.getByPlaceholder(/Quick note/i).fill('Mini-player thought');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/Pinned @ 00:0[1-4]/i)).toBeVisible();

    // Reopen full audio player via Mini-Player title -> time MUST stay at >= 00:16
    await page.getByRole('button', { name: /lecture sample/i }).click();
    await expect(page.locator('header')).toContainText(/00:(1[6-9]|2[0-4])/);

    // Add a YouTube item and verify live seek without reloading iframe element
    await page.getByLabel('Back to library').click();
    await page.locator('#open-add-modal-btn').click();
    await page.getByRole('button', { name: /YouTube Video/i }).click();
    await page.getByPlaceholder('https://www.youtube.com/watch?v=...').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
    await page.getByPlaceholder('Lecture title').fill('Physics Lecture Test');
    await page.getByRole('button', { name: 'Save YouTube Item' }).click();

    const ytFrame = page.locator('iframe[src*="youtube-nocookie.com/embed/M7lc1UVf-VE"]');
    await expect(ytFrame).toBeVisible();
    await ytFrame.evaluate((el) => {
      (el as HTMLElement & { __inklyMarker?: string }).__inklyMarker = 'preserved';
    });
    const initialSrc = await ytFrame.getAttribute('src');

    await page.locator('#note-here-minus-15s-btn').click();
    await page.getByPlaceholder(/Write note anchored at/i).fill('YT lecture insight');
    await page.getByRole('button', { name: /Save @/i }).click();
    await expect(page.getByText('YT lecture insight')).toBeVisible();

    await page.getByRole('button', { name: '00:00' }).first().click();
    const sameElement = await ytFrame.evaluate(
      (el) => (el as HTMLElement & { __inklyMarker?: string }).__inklyMarker === 'preserved'
    );
    expect(sameElement).toBe(true);
    expect(await ytFrame.getAttribute('src')).toBe(initialSrc);

    expect(errors).toEqual([]);
  });

  test('6. Global Notebook, Undo delete, hash Back navigation, and .inkly.zip Backup & Restore', async ({
    page,
    }, testInfo) => {
    const errors = attachErrorGuards(page);
    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    // Add a custom Markdown file, create a note on it, then test Global Notebook + Backup
    const mdPath = path.join(testInfo.outputDir, 'portable-essay.md');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    fs.writeFileSync(mdPath, '# Portable Essay\n\nLocal-first ink endures.');

    await page.locator('#open-add-modal-btn').click();
    await page.getByTestId('add-file-input').setInputFiles(mdPath);
    await expect(page.getByText('Local-first ink endures.')).toBeVisible({ timeout: 15_000 });

    await page.locator('#reader-notes-btn').click();
    await page.getByPlaceholder(/Write a margin note/i).fill('Initial portable note');
    await page.getByRole('button', { name: 'Anchor Note' }).click();
    await page.getByLabel('Close notes').click();

    // Browser Back button returns cleanly from #read/... to #shelf
    await page.goBack();
    await expect(page.getByText('7 items')).toBeVisible();

    // Go to Global Notebook, edit, delete + Undo
    await page.locator('#nav-tab-notes').click();
    await expect(page.getByLabel('Global notebook')).toBeVisible();

    const firstEditBtn = page.getByRole('button', { name: 'Edit note' }).first();
    await firstEditBtn.click();
    await page.locator('article textarea').first().fill('Edited from Global Notebook');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Edited from Global Notebook')).toBeVisible();

    await page.getByRole('button', { name: 'Delete note' }).first().click();
    await expect(page.getByText('Note removed')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Edited from Global Notebook')).toBeVisible();

    // Export full .inkly.zip backup
    await page.locator('#nav-tab-all').click();
    await page.locator('#open-backup-modal-btn').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Full Portable Archive/i }).click();
    const download = await downloadPromise;
    const zipSavePath = path.join(testInfo.outputDir, download.suggestedFilename());
    await download.saveAs(zipSavePath);
    await page.getByRole('button', { name: 'Close backup dialog' }).click();

    // Delete portable-essay from shelf
    await page.getByRole('button', { name: /Actions for portable essay/i }).click();
    await page.getByRole('button', { name: /Remove from Library/i }).click();
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('6 items')).toBeVisible();

    // Restore from .inkly.zip -> portable-essay returns with its binary intact!
    await page.locator('#open-backup-modal-btn').click();
    await page.getByTestId('backup-restore-input').setInputFiles(zipSavePath);
    await expect(page.getByText(/Restored 7 items/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Close backup dialog' }).click();
    await expect(page.getByText('7 items')).toBeVisible();

    await page.getByText('portable essay').first().click();
    await expect(page.getByText('Local-first ink endures.')).toBeVisible();

    await assertNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('7. EPUB Reader: import .epub with cover, paginated/scroll toggle, TOC/search, highlights & zero overflow', async ({
    page,
  }, testInfo) => {
    const errors = attachErrorGuards(page);
    const epubPath = path.join(testInfo.outputDir, 'synthetic-book.epub');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });

    const coverPng = buildTestPngBuffer(240, 340, [242, 236, 224], [158, 71, 42]);
    const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
    const contentOpf = `<?xml version="1.0" encoding="utf-8"?>
<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>E2E EPUB Monograph</dc:title>
    <dc:creator>Test Essayist</dc:creator>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cover-img" href="images/cover.png" media-type="image/png" properties="cover-image"/>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`;
    const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<body><nav epub:type="toc"><ol>
  <li><a href="ch1.xhtml">I. Paper &amp; Ink</a></li>
  <li><a href="ch2.xhtml">II. Horizon Notes</a></li>
</ol></nav></body></html>`;
    const ch1 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <h1>I. Paper &amp; Ink</h1>
  <img src="images/cover.png" alt="Cover figure" />
  <p>Calm typography sustains long-form reading across chapters.</p>
</body></html>`;
    const ch2 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <h1>II. Horizon Notes</h1>
  <p>Distant light reveals subtle constellations in deep stillness.</p>
</body></html>`;

    const epubBytes = zipSync({
      mimetype: strToU8('application/epub+zip'),
      'META-INF/container.xml': strToU8(containerXml),
      'OEBPS/content.opf': strToU8(contentOpf),
      'OEBPS/nav.xhtml': strToU8(navXhtml),
      'OEBPS/images/cover.png': new Uint8Array(coverPng),
      'OEBPS/ch1.xhtml': strToU8(ch1),
      'OEBPS/ch2.xhtml': strToU8(ch2),
    });
    fs.writeFileSync(epubPath, epubBytes);

    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    await page.locator('#open-add-modal-btn').click();
    await page.getByTestId('add-file-input').setInputFiles(epubPath);

    await expect(page.locator('#reader-page-indicator')).toContainText('Ch. 1 / 2', {
      timeout: 15_000,
    });
    await expect(page.getByText('Calm typography sustains long-form reading')).toBeVisible();
    await expect(page.locator('.inkly-epub-prose img').first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Search across chapters & jump to Chapter 2
    await page.locator('#reader-search-btn').click();
    await page.getByPlaceholder('Search words in this book...').fill('constellations');
    await expect(page.getByText(/Horizon Notes/i).first()).toBeVisible();
    await page.getByText(/Distant light reveals/i).first().click();
    await expect(page.locator('#reader-page-indicator')).toContainText('Ch. 2 / 2');

    // Switch EPUB layout between Paginated and Continuous Scroll via Settings
    await page.locator('#reader-settings-btn').click();
    await page.getByRole('button', { name: 'Continuous Scroll' }).click();
    await page.getByLabel('Close settings').click();
    await expect(page.getByRole('button', { name: 'Previous Chapter' })).toBeVisible();

    // Highlight text in EPUB Chapter 2
    await page.evaluate(() => {
      const p = document.querySelector('.inkly-epub-prose p');
      if (!p || !p.firstChild) return;
      const range = document.createRange();
      range.setStart(p.firstChild, 0);
      range.setEnd(p.firstChild, 13);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await expect(page.getByRole('button', { name: 'Highlight Amber' })).toBeVisible();
    await page.getByRole('button', { name: 'Highlight Amber' }).click();
    await expect(page.locator('.inkly-epub-prose mark.inkly-highlight').first()).toBeVisible();

    // Verify extracted cover renders on Shelf
    await page.getByLabel('Back to library').click();
    await expect(page.getByText('E2E EPUB Monograph').first()).toBeVisible();
    await expect(page.getByText('7 items')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('8. Interactive HTML (JS On) + Toggle to Clean Reader (JS Off) & Escape BackHandler', async ({
    page,
  }, testInfo) => {
    const errors = attachErrorGuards(page);
    const htmlPath = path.join(testInfo.outputDir, 'interactive-studio.html');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    fs.writeFileSync(
      htmlPath,
      `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Interactive Study App</title>
  <style>
    body { background: rgb(15, 23, 42); color: #f8fafc; font-family: sans-serif; padding: 24px; }
    button { background: #38bdf8; color: #0f172a; padding: 8px 14px; border: 0; border-radius: 8px; font-weight: 700; }
  </style>
</head>
<body>
  <h1>Interactive Counter</h1>
  <p id="status">Count: <span id="val">0</span></p>
  <button id="inc-btn" type="button">Increment Counter</button>
  <script>
    const stored = Number(localStorage.getItem('cnt') || '0');
    const span = document.getElementById('val');
    span.textContent = String(stored);
    document.getElementById('inc-btn').addEventListener('click', () => {
      const next = Number(span.textContent) + 1;
      span.textContent = String(next);
      localStorage.setItem('cnt', String(next));
    });
  </script>
</body>
</html>`
    );

    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    await page.locator('#open-add-modal-btn').click();
    // Verify Escape closes AddModal via BackHandler
    await page.keyboard.press('Escape');
    await expect(page.getByText('Add to Inkly')).not.toBeVisible();

    await page.locator('#open-add-modal-btn').click();
    await page.getByTestId('add-file-input').setInputFiles(htmlPath);

    await expect(page.locator('#reader-html-js-btn')).toContainText('JS On', { timeout: 15_000 });
    const frame = page.frameLocator('iframe[title="interactive studio"]');
    await expect(frame.locator('#inc-btn')).toBeVisible();
    const bg = await frame.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe('rgb(15, 23, 42)');

    // Click interactive JS button inside sandbox -> counter updates cleanly (localStorage works without SecurityError!)
    await frame.locator('#inc-btn').click();
    await expect(frame.locator('#val')).toHaveText('1');

    // Toggle JS Off -> Clean Reader mode applies Inkly typography & strips script/custom dark bg
    await page.locator('#reader-html-js-btn').click();
    await expect(page.locator('#reader-html-js-btn')).toContainText('JS Off');
    const cleanBg = await frame.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(cleanBg).toBe('rgb(244, 241, 234)');

    // Toggle JS On -> Interactive mode resumes cleanly
    await page.locator('#reader-html-js-btn').click();
    await expect(page.locator('#reader-html-js-btn')).toContainText('JS On');
    await frame.locator('#inc-btn').click();
    await expect(frame.locator('#val')).toHaveText('1');

    await assertNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('9. Wishlist shelves, priority filter, Acquire to Library & Storage overview', async ({
    page,
  }, testInfo) => {
    const errors = attachErrorGuards(page);
    const mdPath = path.join(testInfo.outputDir, 'acquired-book.md');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    fs.writeFileSync(mdPath, '# Acquired Treatise\n\nMoved seamlessly from wishlist.');

    await page.goto('/');
    await expect(page.getByText('6 items')).toBeVisible({ timeout: 20_000 });

    await page.locator('#nav-tab-wishlist').click();
    await expect(page.getByText(/Your reading wishlist is empty/i)).toBeVisible();

    await page.locator('#open-wishlist-add-btn').click();
    await page.getByPlaceholder(/Gödel, Escher, Bach/i).fill('Acquired Treatise');
    await page.getByRole('button', { name: 'Up Next' }).click();
    await page.getByPlaceholder(/Philosophy, Hindi Lit/i).fill('Epistemology');
    await page.getByRole('button', { name: 'Save to Wishlist' }).click();

    await expect(page.getByText('Acquired Treatise')).toBeVisible();
    await expect(page.getByRole('button', { name: /Epistemology/i })).toBeVisible();

    // Acquire to Library -> removes from wishlist upon import
    await page.getByRole('button', { name: 'Add to Library' }).click();
    await page.getByTestId('add-file-input').setInputFiles(mdPath);
    await expect(page.getByText('Moved seamlessly from wishlist.')).toBeVisible({ timeout: 15_000 });

    await page.getByLabel('Back to library').click();
    await page.locator('#nav-tab-wishlist').click();
    await expect(page.getByText(/Your reading wishlist is empty/i)).toBeVisible();

    // Verify Storage & Index overview inside BackupModal
    await page.locator('#nav-tab-all').click();
    await page.locator('#open-backup-modal-btn').click();
    await expect(page.getByText(/Local Space/i)).toBeVisible();
    await page.getByRole('button', { name: 'Close backup dialog' }).click();

    await assertNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
});
