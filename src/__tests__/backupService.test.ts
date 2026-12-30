import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/schema';
import {
  buildFullArchiveZip,
  buildMetadataBackupPayload,
  importBackupFile,
  relinkItemFile,
  restoreFromManifest,
} from '../services/backupService';
import { readBinaryText, resetOpfsProbeCacheForTests, saveBinaryFile } from '../services/storageService';

async function clearAll() {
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
  resetOpfsProbeCacheForTests();
}

describe('Backup & Restore Service', () => {
  beforeEach(async () => {
    await clearAll();
  });

  it('exports and restores a full portable .inkly.zip archive including local files and captures', async () => {
    const mdUri = await saveBinaryFile(
      'md_1',
      'file_md_1',
      new Blob(['# Portable Note'], { type: 'text/markdown' }),
      'text/markdown'
    );
    const capUri = await saveBinaryFile(
      'cap_1',
      'cap_p1',
      new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'image/webp' }),
      'image/webp'
    );

    await db.items.bulkPut([
      {
        id: 'md_1',
        title: 'Portable MD',
        type: 'md',
        fileUriOrUrl: mdUri,
        mimeType: 'text/markdown',
        tags: ['Portable'],
        progress: 0.4,
        lastUnit: 1,
        createdAt: 1,
        lastOpenedAt: 2,
      },
      {
        id: 'cap_1',
        title: 'Portable Scan',
        type: 'book-capture',
        fileUriOrUrl: capUri,
        coverUri: capUri,
        tags: ['Scan'],
        totalUnits: 1,
        progress: 1,
        lastUnit: 1,
        createdAt: 1,
        lastOpenedAt: 3,
      },
    ]);
    await db.capturedPages.put({
      id: 'cp1',
      itemId: 'cap_1',
      orderIndex: 1,
      printedPageLabel: 'p. 1',
      imageUri: capUri,
      createdAt: 1,
    });
    await db.notes.put({
      id: 'note_1',
      itemId: 'md_1',
      kind: 'note',
      anchorType: 'page',
      anchorValue: 1,
      contextLabel: 'Doc',
      content: 'Must survive archive round-trip',
      createdAt: 5,
      updatedAt: 5,
    });
    await db.wishlist.put({
      id: 'wish_1',
      title: 'The Art of Doing Science and Engineering',
      author: 'Richard Hamming',
      format: 'epub',
      priority: 'high',
      tags: ['Science'],
      createdAt: 10,
      updatedAt: 10,
    });

    const zipBytes = await buildFullArchiveZip();
    await clearAll();
    expect(await db.items.count()).toBe(0);

    const zipFile = new File([zipBytes as BlobPart], 'inkly-test.inkly.zip', {
      type: 'application/zip',
    });
    const res = await importBackupFile(zipFile);
    expect(res.itemsImported).toBe(2);
    expect(res.notesImported).toBe(1);
    expect(res.capturesImported).toBe(1);
    expect(res.wishlistImported).toBe(1);
    expect(res.missingBinaryCount).toBe(0);
    expect((await db.wishlist.get('wish_1'))?.title).toBe(
      'The Art of Doing Science and Engineering'
    );

    const restoredMd = await db.items.get('md_1');
    expect(restoredMd?.missingBinary).toBe(false);
    expect(await readBinaryText(restoredMd!.fileUriOrUrl)).toBe('# Portable Note');
    expect((await db.notes.get('note_1'))?.content).toBe('Must survive archive round-trip');
  });

  it('flags missing local binaries on metadata-only .inkly.json restore and allows relinking', async () => {
    const uri = await saveBinaryFile(
      'doc_2',
      'file_2',
      new Blob(['Hello'], { type: 'text/markdown' }),
      'text/markdown'
    );
    await db.items.put({
      id: 'doc_2',
      title: 'Metadata Item',
      type: 'md',
      fileUriOrUrl: uri,
      mimeType: 'text/markdown',
      tags: [],
      progress: 0.25,
      lastUnit: 1,
      createdAt: 1,
      lastOpenedAt: 1,
    });

    const manifest = await buildMetadataBackupPayload();
    await clearAll();

    const result = await restoreFromManifest(manifest);
    expect(result.itemsImported).toBe(1);
    expect(result.missingBinaryCount).toBe(1);

    const flagged = await db.items.get('doc_2');
    expect(flagged?.missingBinary).toBe(true);

    const relinked = await relinkItemFile(
      'doc_2',
      new File(['Restored contents'], 'doc_2.md', { type: 'text/markdown' })
    );
    expect(relinked?.missingBinary).toBe(false);
    expect(await readBinaryText(relinked!.fileUriOrUrl)).toBe('Restored contents');
  });
});
