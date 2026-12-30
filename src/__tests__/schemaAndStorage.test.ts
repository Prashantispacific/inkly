import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  db,
  DEFAULT_READER_STATE,
  getAppSetting,
  getOrCreateReaderState,
  setAppSetting,
  updateReaderState,
} from '../db/schema';
import {
  acquireObjectUrl,
  deleteBinaryFile,
  deleteItemCascade,
  readBinaryBlob,
  readBinaryText,
  releaseObjectUrl,
  resetOpfsProbeCacheForTests,
  saveBinaryFile,
} from '../services/storageService';
import { ensureSeededLibrary, restoreSampleLibrary } from '../services/seedService';

async function clearDb() {
  await db.transaction(
    'rw',
    [db.items, db.capturedPages, db.readerStates, db.notes, db.blobs, db.appSettings, db.wishlist],
    async () => {
      await db.items.clear();
      await db.capturedPages.clear();
      await db.readerStates.clear();
      await db.notes.clear();
      await db.blobs.clear();
      await db.appSettings.clear();
      await db.wishlist.clear();
    }
  );
  localStorage.clear();
  resetOpfsProbeCacheForTests();
}

describe('Schema, Storage & Seeding', () => {
  beforeEach(async () => {
    await clearDb();
  });

  it('creates and updates per-item ReaderState with defaults', async () => {
    const state = await getOrCreateReaderState('book_1');
    expect(state.theme).toBe(DEFAULT_READER_STATE.theme);
    expect(state.epaperColorMode).toBe('smart');
    expect(state.marginPx).toBe(24);

    const updated = await updateReaderState('book_1', {
      theme: 'oled',
      marginPx: 40,
      epaperColorMode: 'crisp',
    });
    expect(updated.theme).toBe('oled');
    expect(updated.marginPx).toBe(40);
    expect(updated.epaperColorMode).toBe('crisp');

    const reloaded = await getOrCreateReaderState('book_1');
    expect(reloaded.theme).toBe('oled');
  });

  it('persists and retrieves appSettings', async () => {
    expect(await getAppSetting('globalTheme', 'kindle')).toBe('kindle');
    await setAppSetting('globalTheme', 'sepia');
    expect(await getAppSetting('globalTheme', 'kindle')).toBe('sepia');
  });

  it('saves, reads, ref-counts object URLs, and cascades delete cleanly', async () => {
    const blob = new Blob(['# Hello Inkly'], { type: 'text/markdown' });
    const uri = await saveBinaryFile('item_1', 'file_1', blob, 'text/markdown');
    expect(uri.startsWith('blob:') || uri.startsWith('opfs:')).toBe(true);

    const readText = await readBinaryText(uri);
    expect(readText).toBe('# Hello Inkly');

    const u1 = await acquireObjectUrl(uri);
    const u2 = await acquireObjectUrl(uri);
    expect(u1).toBeTruthy();
    expect(u1).toBe(u2);
    releaseObjectUrl(uri);
    releaseObjectUrl(uri);

    await db.items.put({
      id: 'item_1',
      title: 'Test MD',
      type: 'md',
      fileUriOrUrl: uri,
      tags: ['Test'],
      progress: 0,
      lastUnit: 1,
      createdAt: 1,
      lastOpenedAt: 1,
    });
    await db.notes.put({
      id: 'n1',
      itemId: 'item_1',
      kind: 'note',
      anchorType: 'page',
      anchorValue: 1,
      contextLabel: 'Doc',
      content: 'Note',
      createdAt: 1,
      updatedAt: 1,
    });

    await deleteItemCascade('item_1');
    expect(await db.items.get('item_1')).toBeUndefined();
    expect(await db.notes.where('itemId').equals('item_1').count()).toBe(0);
    expect(await readBinaryBlob(uri)).toBeNull();
    await deleteBinaryFile(uri);
  });

  it('does not respawn deleted starter books on reload unless restoreSampleLibrary is called', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation((url: string | URL) => {
      const s = String(url);
      if (s.includes('/books/') || s.includes('/samples/')) {
        return Promise.resolve({
          ok: true,
          blob: async () => new Blob(['<html><body><h1>Philosophy</h1></body></html>'], { type: 'text/html' }),
        } as Response);
      }
      return Promise.resolve({ ok: false } as Response);
    });

    try {
      await ensureSeededLibrary();
      const seededBook = await db.items.get('book_philosophy_russell');
      expect(seededBook).toBeDefined();

      // User deletes the starter book
      await deleteItemCascade('book_philosophy_russell');
      expect(await db.items.get('book_philosophy_russell')).toBeUndefined();

      // Reload app -> must NOT respawn deleted starter book
      await ensureSeededLibrary();
      expect(await db.items.get('book_philosophy_russell')).toBeUndefined();

      // Explicit Restore Books -> brings it back
      await restoreSampleLibrary();
      expect(await db.items.get('book_philosophy_russell')).toBeDefined();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
