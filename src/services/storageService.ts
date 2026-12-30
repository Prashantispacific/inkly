import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { db, getAppSetting, setAppSetting } from '../db/schema';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

let opfsSupportedCache: boolean | null = null;

async function getOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
      return null;
    }
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('inkly_files', { create: true });
  } catch {
    return null;
  }
}

async function canWriteOpfs(): Promise<boolean> {
  if (opfsSupportedCache !== null) return opfsSupportedCache;
  try {
    const dir = await getOpfsDir();
    if (!dir) {
      opfsSupportedCache = false;
      return false;
    }
    const testHandle = await dir.getFileHandle('__inkly_probe__', { create: true });
    const supported = typeof testHandle.createWritable === 'function';
    await dir.removeEntry('__inkly_probe__').catch(() => undefined);
    opfsSupportedCache = supported;
    return supported;
  } catch {
    opfsSupportedCache = false;
    return false;
  }
}

export function resetOpfsProbeCacheForTests(): void {
  opfsSupportedCache = null;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported environments
  }
  return false;
}

export async function saveBinaryFile(
  itemId: string,
  fileId: string,
  blob: Blob,
  mimeType?: string
): Promise<string> {
  const safeMime = mimeType || blob.type || 'application/octet-stream';
  if (Capacitor.isNativePlatform()) {
    try {
      const path = `inkly/${itemId}/${fileId}`;
      const base64 = arrayBufferToBase64(await blobToArrayBuffer(blob));
      await Filesystem.writeFile({
        path,
        data: base64,
        directory: Directory.Data,
        recursive: true,
      });
      return `cap:${path}|${safeMime}`;
    } catch {
      // Fall back cleanly to IndexedDB blobs if native write fails
    }
  }

  if (await canWriteOpfs()) {
    try {
      const dir = await getOpfsDir();
      if (dir) {
        const safeName = `${itemId}_${fileId}`.replace(/[^a-zA-Z0-9._-]/g, '_');
        const handle = await dir.getFileHandle(safeName, { create: true });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return `opfs:${safeName}|${safeMime}`;
      }
    } catch {
      // Fall back cleanly to IndexedDB blobs
    }
  }

  const bytes = new Uint8Array(await blobToArrayBuffer(blob));
  await db.blobs.put({
    id: fileId,
    itemId,
    mimeType: safeMime,
    size: blob.size,
    bytes,
    createdAt: Date.now(),
  });
  return `blob:${fileId}`;
}

export async function readBinaryBlob(uri: string): Promise<Blob | null> {
  if (!uri) return null;

  if (uri.startsWith('cap:')) {
    if (!Capacitor.isNativePlatform()) return null;
    const [rawPath, mime = 'application/octet-stream'] = uri.slice(4).split('|');
    try {
      const result = await Filesystem.readFile({ path: rawPath, directory: Directory.Data });
      if (typeof result.data === 'string') {
        return base64ToBlob(result.data, mime);
      }
      return result.data;
    } catch {
      return null;
    }
  }

  if (uri.startsWith('opfs:')) {
    const [fileName, mime = 'application/octet-stream'] = uri.slice(5).split('|');
    const opfs = await getOpfsDir();
    if (!opfs) return null;
    try {
      const handle = await opfs.getFileHandle(fileName);
      const file = await handle.getFile();
      return mime && file.type !== mime ? new Blob([file], { type: mime }) : file;
    } catch {
      return null;
    }
  }

  if (uri.startsWith('blob:')) {
    const id = uri.slice(5);
    const record = await db.blobs.get(id);
    if (!record) return null;
    if (record.bytes) {
      return new Blob([record.bytes as BlobPart], {
        type: record.mimeType || 'application/octet-stream',
      });
    }
    if (typeof Blob !== 'undefined' && record.blob instanceof Blob) {
      if (record.mimeType && record.blob.type !== record.mimeType) {
        return new Blob([record.blob], { type: record.mimeType });
      }
      return record.blob;
    }
    return null;
  }

  return null;
}

export async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return await blob.arrayBuffer();
  }
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function readBinaryText(uri: string): Promise<string> {
  const blob = await readBinaryBlob(uri);
  if (!blob) return '';
  if (typeof blob.text === 'function') {
    return await blob.text();
  }
  const buf = await blobToArrayBuffer(blob);
  return new TextDecoder().decode(buf);
}

export async function readBinaryArrayBuffer(uri: string): Promise<ArrayBuffer | null> {
  const blob = await readBinaryBlob(uri);
  if (!blob) return null;
  return await blobToArrayBuffer(blob);
}

export async function createObjectUrlForUri(uri: string): Promise<string | null> {
  const blob = await readBinaryBlob(uri);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

// Reference-counted Object URL cache for shared thumbnails/assets
const objectUrlRefs = new Map<string, { url: string; count: number }>();

export async function acquireObjectUrl(uri: string): Promise<string | null> {
  if (!uri) return null;
  const existing = objectUrlRefs.get(uri);
  if (existing) {
    existing.count += 1;
    return existing.url;
  }
  const url = await createObjectUrlForUri(uri);
  if (!url) return null;
  objectUrlRefs.set(uri, { url, count: 1 });
  return url;
}

export function releaseObjectUrl(uri: string): void {
  const entry = objectUrlRefs.get(uri);
  if (!entry) return;
  entry.count -= 1;
  if (entry.count <= 0) {
    URL.revokeObjectURL(entry.url);
    objectUrlRefs.delete(uri);
  }
}

export async function deleteBinaryFile(uri: string): Promise<void> {
  if (!uri) return;
  const cached = objectUrlRefs.get(uri);
  if (cached) {
    URL.revokeObjectURL(cached.url);
    objectUrlRefs.delete(uri);
  }

  if (uri.startsWith('cap:')) {
    if (!Capacitor.isNativePlatform()) return;
    const [rawPath] = uri.slice(4).split('|');
    await Filesystem.deleteFile({ path: rawPath, directory: Directory.Data }).catch(() => undefined);
    return;
  }
  if (uri.startsWith('opfs:')) {
    const [fileName] = uri.slice(5).split('|');
    const opfs = await getOpfsDir();
    if (opfs) {
      await opfs.removeEntry(fileName).catch(() => undefined);
    }
    return;
  }
  if (uri.startsWith('blob:')) {
    const id = uri.slice(5);
    await db.blobs.delete(id);
  }
}

/**
 * Generates and stores a lightweight WebP/JPEG cover thumbnail from a canvas.
 */
export async function saveCanvasCoverThumbnail(
  itemId: string,
  sourceCanvas: HTMLCanvasElement,
  maxWidth = 280
): Promise<string | undefined> {
  try {
    const scale = Math.min(1, maxWidth / Math.max(1, sourceCanvas.width));
    const w = Math.max(1, Math.round(sourceCanvas.width * scale));
    const h = Math.max(1, Math.round(sourceCanvas.height * scale));
    const thumb = document.createElement('canvas');
    thumb.width = w;
    thumb.height = h;
    const ctx = thumb.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(sourceCanvas, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      thumb.toBlob((b) => resolve(b), 'image/webp', 0.82)
    );
    if (!blob) return undefined;
    return await saveBinaryFile(itemId, `cover_${itemId}`, blob, blob.type || 'image/webp');
  } catch {
    return undefined;
  }
}

/**
 * Scales and stores an image Blob (e.g., extracted EPUB cover) as a lightweight thumbnail.
 */
export async function saveImageBlobCoverThumbnail(
  itemId: string,
  coverBlob: Blob,
  maxWidth = 320
): Promise<string | undefined> {
  const url = URL.createObjectURL(coverBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid cover image'));
      el.src = url;
    });
    const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return await saveBinaryFile(itemId, `cover_${itemId}`, coverBlob, coverBlob.type);
    ctx.drawImage(img, 0, 0, w, h);
    const thumbUri = await saveCanvasCoverThumbnail(itemId, canvas, maxWidth);
    if (thumbUri) return thumbUri;
    return await saveBinaryFile(itemId, `cover_${itemId}`, coverBlob, coverBlob.type);
  } catch {
    return await saveBinaryFile(itemId, `cover_${itemId}`, coverBlob, coverBlob.type).catch(
      () => undefined
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface LibraryStorageStats {
  totalTrackedBytes: number;
  byType: Record<string, { count: number; bytes: number }>;
  backend: 'native' | 'opfs' | 'indexeddb';
  quotaEstimate?: { usage: number; quota: number };
  missingCount: number;
}

export async function getLibraryStorageStats(): Promise<LibraryStorageStats> {
  const items = await db.items.toArray();
  const byType: Record<string, { count: number; bytes: number }> = {};
  let totalTrackedBytes = 0;
  let missingCount = 0;

  for (const it of items) {
    const bytes = it.fileSize || 0;
    totalTrackedBytes += bytes;
    if (it.missingBinary) missingCount += 1;
    const bucket = byType[it.type] ?? { count: 0, bytes: 0 };
    bucket.count += 1;
    bucket.bytes += bytes;
    byType[it.type] = bucket;
  }

  let backend: LibraryStorageStats['backend'] = 'indexeddb';
  if (Capacitor.isNativePlatform()) {
    backend = 'native';
  } else if (await canWriteOpfs()) {
    backend = 'opfs';
  }

  let quotaEstimate: LibraryStorageStats['quotaEstimate'];
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
        quotaEstimate = { usage: est.usage, quota: est.quota };
      }
    }
  } catch {
    // Ignore unsupported estimate environments
  }

  return {
    totalTrackedBytes,
    byType,
    backend,
    quotaEstimate,
    missingCount,
  };
}

export async function triggerExportDownload(filename: string, blob: Blob): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    const safeName = filename.replace(/[/\\?%*:|"<>]/g, '_');
    const base64 = arrayBufferToBase64(await blobToArrayBuffer(blob));
    try {
      await Filesystem.writeFile({
        path: `Inkly/${safeName}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
      return `Documents/Inkly/${safeName}`;
    } catch {
      await Filesystem.writeFile({
        path: `Inkly/${safeName}`,
        data: base64,
        directory: Directory.Data,
        recursive: true,
      });
      return `AppData/Inkly/${safeName}`;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return null;
}

export async function deleteItemCascade(itemId: string): Promise<void> {
  const item = await db.items.get(itemId);
  const pages = await db.capturedPages.where('itemId').equals(itemId).toArray();

  if (item?.fileUriOrUrl && item.type !== 'yt') {
    await deleteBinaryFile(item.fileUriOrUrl);
  }
  if (item?.coverUri) {
    await deleteBinaryFile(item.coverUri);
  }
  for (const page of pages) {
    await deleteBinaryFile(page.imageUri);
  }

  if (itemId.startsWith('sample_') || itemId.startsWith('book_')) {
    const dismissed = await getAppSetting<string[]>('dismissedSamples', []);
    if (!dismissed.includes(itemId)) {
      await setAppSetting('dismissedSamples', [...dismissed, itemId]);
    }
  }

  await db.transaction('rw', [db.items, db.capturedPages, db.readerStates, db.notes, db.blobs], async () => {
    await db.items.delete(itemId);
    await db.capturedPages.where('itemId').equals(itemId).delete();
    await db.readerStates.delete(itemId);
    await db.notes.where('itemId').equals(itemId).delete();
    await db.blobs.where('itemId').equals(itemId).delete();
  });
}
