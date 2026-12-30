import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  db,
  type CapturedPage,
  type LibraryItem,
  type Note,
  type ReaderState,
  type WishlistItem,
} from '../db/schema';
import { createId } from '../utils/formatters';
import { blobToArrayBuffer, readBinaryBlob, saveBinaryFile, triggerExportDownload } from './storageService';

export interface InklyBackupManifest {
  version: 1 | 2 | 3;
  exportedAt: number;
  items: LibraryItem[];
  notes: Note[];
  readerStates: ReaderState[];
  capturedPages: CapturedPage[];
  wishlist?: WishlistItem[];
  assetMap?: Record<string, string>;
}

export interface ImportBackupResult {
  itemsImported: number;
  notesImported: number;
  capturesImported: number;
  wishlistImported: number;
  missingBinaryCount: number;
}

export async function buildMetadataBackupPayload(): Promise<InklyBackupManifest> {
  const [items, notes, readerStates, capturedPages, wishlist] = await Promise.all([
    db.items.toArray(),
    db.notes.toArray(),
    db.readerStates.toArray(),
    db.capturedPages.toArray(),
    db.wishlist.toArray(),
  ]);
  return {
    version: 3,
    exportedAt: Date.now(),
    items,
    notes,
    readerStates,
    capturedPages,
    wishlist,
  };
}

export async function exportLibraryMetadataBackup(): Promise<string | null> {
  const payload = await buildMetadataBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  return await triggerExportDownload(
    `inkly-backup-${new Date().toISOString().slice(0, 10)}.inkly.json`,
    blob
  );
}

export async function buildFullArchiveZip(): Promise<Uint8Array> {
  const payload = await buildMetadataBackupPayload();
  const archiveEntries: Record<string, Uint8Array> = {};
  const assetMap: Record<string, string> = {};

  const collectUri = async (uri: string | undefined, archivePath: string) => {
    if (!uri || uri.startsWith('http') || assetMap[uri]) return;
    const blob = await readBinaryBlob(uri);
    if (!blob) return;
    const buf = await blobToArrayBuffer(blob);
    archiveEntries[archivePath] = new Uint8Array(buf);
    assetMap[uri] = archivePath;
  };

  for (const item of payload.items) {
    if (item.type !== 'yt' && item.fileUriOrUrl) {
      await collectUri(item.fileUriOrUrl, `assets/item_${item.id}`);
    }
    if (item.coverUri) {
      await collectUri(item.coverUri, `assets/cover_${item.id}`);
    }
  }

  for (const page of payload.capturedPages) {
    await collectUri(page.imageUri, `assets/page_${page.itemId}_${page.id}`);
  }

  const manifest: InklyBackupManifest = {
    ...payload,
    assetMap,
  };
  archiveEntries['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));

  return zipSync(archiveEntries, { level: 6 });
}

export async function exportFullArchiveBackup(): Promise<string | null> {
  const bytes = await buildFullArchiveZip();
  const blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
  return await triggerExportDownload(
    `inkly-archive-${new Date().toISOString().slice(0, 10)}.inkly.zip`,
    blob
  );
}

function validateManifest(raw: unknown): InklyBackupManifest {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Inkly backup format.');
  }
  const obj = raw as Partial<InklyBackupManifest>;
  if (
    (obj.version !== 1 && obj.version !== 2 && obj.version !== 3) ||
    !Array.isArray(obj.items) ||
    !Array.isArray(obj.notes)
  ) {
    throw new Error('Backup manifest is missing required Inkly fields.');
  }
  return {
    version: obj.version,
    exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
    items: obj.items,
    notes: obj.notes,
    readerStates: Array.isArray(obj.readerStates) ? obj.readerStates : [],
    capturedPages: Array.isArray(obj.capturedPages) ? obj.capturedPages : [],
    wishlist: Array.isArray(obj.wishlist) ? obj.wishlist : [],
    assetMap: obj.assetMap && typeof obj.assetMap === 'object' ? obj.assetMap : undefined,
  };
}

export async function restoreFromManifest(
  manifest: InklyBackupManifest,
  archiveFiles?: Record<string, Uint8Array>
): Promise<ImportBackupResult> {
  const remappedUris = new Map<string, string>();
  const assetMap = manifest.assetMap ?? {};

  const restoreBinaryIfIncluded = async (
    itemId: string,
    originalUri: string | undefined,
    mimeType?: string
  ): Promise<string | undefined> => {
    if (!originalUri) return originalUri;
    if (remappedUris.has(originalUri)) return remappedUris.get(originalUri);

    const archivePath = assetMap[originalUri];
    if (archiveFiles && archivePath && archiveFiles[archivePath]) {
      const data = archiveFiles[archivePath];
      const safeMime = mimeType || 'application/octet-stream';
      const blob = new Blob([data as BlobPart], { type: safeMime });
      const newUri = await saveBinaryFile(itemId, createId('restored'), blob, safeMime);
      remappedUris.set(originalUri, newUri);
      return newUri;
    }

    return originalUri;
  };

  let missingBinaryCount = 0;
  const restoredItems: LibraryItem[] = [];
  for (const item of manifest.items) {
    let nextUri = item.fileUriOrUrl;
    let nextCover = item.coverUri;
    let missingBinary = false;

    if (item.type !== 'yt') {
      nextUri = (await restoreBinaryIfIncluded(item.id, item.fileUriOrUrl, item.mimeType)) ?? '';
      if (item.coverUri) {
        nextCover = await restoreBinaryIfIncluded(item.id, item.coverUri, 'image/webp');
      }
      if (item.type === 'book-capture') {
        // Verified after capturedPages below
        missingBinary = false;
      } else {
        const existingBlob = nextUri ? await readBinaryBlob(nextUri) : null;
        if (!existingBlob) {
          missingBinary = true;
          missingBinaryCount += 1;
        }
      }
    }

    restoredItems.push({
      ...item,
      fileUriOrUrl: nextUri,
      coverUri: nextCover,
      missingBinary,
    });
  }

  const restoredPages: CapturedPage[] = [];
  for (const page of manifest.capturedPages) {
    const newUri = (await restoreBinaryIfIncluded(page.itemId, page.imageUri, 'image/webp')) ?? page.imageUri;
    restoredPages.push({
      ...page,
      imageUri: newUri,
    });
  }

  // Flag book-capture items missing their first captured image
  for (const item of restoredItems) {
    if (item.type === 'book-capture') {
      const firstPage = restoredPages.find((p) => p.itemId === item.id);
      const blob = firstPage ? await readBinaryBlob(firstPage.imageUri) : null;
      if (!blob) {
        item.missingBinary = true;
        missingBinaryCount += 1;
      } else {
        item.fileUriOrUrl = firstPage!.imageUri;
      }
    }
  }

  const wishlistItems = manifest.wishlist ?? [];

  await db.transaction(
    'rw',
    [db.items, db.notes, db.readerStates, db.capturedPages, db.wishlist],
    async () => {
      if (restoredItems.length > 0) await db.items.bulkPut(restoredItems);
      if (manifest.notes.length > 0) await db.notes.bulkPut(manifest.notes);
      if (manifest.readerStates.length > 0) await db.readerStates.bulkPut(manifest.readerStates);
      if (restoredPages.length > 0) await db.capturedPages.bulkPut(restoredPages);
      if (wishlistItems.length > 0) await db.wishlist.bulkPut(wishlistItems);
    }
  );

  return {
    itemsImported: restoredItems.length,
    notesImported: manifest.notes.length,
    capturesImported: restoredPages.length,
    wishlistImported: wishlistItems.length,
    missingBinaryCount,
  };
}

export async function importBackupFile(file: File): Promise<ImportBackupResult> {
  const lower = file.name.toLowerCase();
  const buf = await blobToArrayBuffer(file);

  if (lower.endsWith('.zip')) {
    const unzipped = unzipSync(new Uint8Array(buf));
    const manifestEntry = unzipped['manifest.json'];
    if (!manifestEntry) {
      throw new Error('Archive is missing manifest.json.');
    }
    const manifest = validateManifest(JSON.parse(strFromU8(manifestEntry)));
    return await restoreFromManifest(manifest, unzipped);
  }

  const text = new TextDecoder().decode(new Uint8Array(buf));
  const manifest = validateManifest(JSON.parse(text));
  return await restoreFromManifest(manifest);
}

export async function relinkItemFile(itemId: string, file: File): Promise<LibraryItem | null> {
  const item = await db.items.get(itemId);
  if (!item) return null;
  const newUri = await saveBinaryFile(itemId, createId('file'), file, file.type);
  const updated: LibraryItem = {
    ...item,
    fileUriOrUrl: newUri,
    mimeType: file.type || item.mimeType,
    fileSize: file.size,
    missingBinary: false,
  };
  await db.items.put(updated);
  return updated;
}
