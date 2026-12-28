import { Capacitor } from '@capacitor/core';
import { db } from '../db/schema';

interface CapacitorFilesystemPlugin {
  writeFile(opts: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }): Promise<{ uri: string }>;
  readFile(opts: { path: string; directory: string }): Promise<{ data: string }>;
  deleteFile(opts: { path: string; directory: string }): Promise<void>;
}

function getCapacitorFilesystem(): CapacitorFilesystemPlugin | null {
  if (!Capacitor.isNativePlatform()) return null;
  const win = window as unknown as {
    Capacitor?: { Plugins?: { Filesystem?: CapacitorFilesystemPlugin } };
  };
  return win.Capacitor?.Plugins?.Filesystem ?? null;
}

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
  const fs = getCapacitorFilesystem();

  if (fs) {
    const path = `inkly/${itemId}/${fileId}`;
    const base64 = arrayBufferToBase64(await blob.arrayBuffer());
    await fs.writeFile({
      path,
      data: base64,
      directory: 'DATA',
      recursive: true,
    });
    return `cap:${path}|${safeMime}`;
  }

  await db.blobs.put({
    id: fileId,
    itemId,
    mimeType: safeMime,
    size: blob.size,
    blob,
    createdAt: Date.now(),
  });
  return `blob:${fileId}`;
}

export async function readBinaryBlob(uri: string): Promise<Blob | null> {
  if (!uri) return null;

  if (uri.startsWith('cap:')) {
    const fs = getCapacitorFilesystem();
    if (!fs) return null;
    const [rawPath, mime = 'application/octet-stream'] = uri.slice(4).split('|');
    const result = await fs.readFile({ path: rawPath, directory: 'DATA' });
    return base64ToBlob(result.data, mime);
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
    return record?.blob ?? null;
  }

  return null;
}

export async function readBinaryText(uri: string): Promise<string> {
  const blob = await readBinaryBlob(uri);
  if (!blob) return '';
  return await blob.text();
}

export async function readBinaryArrayBuffer(uri: string): Promise<ArrayBuffer | null> {
  const blob = await readBinaryBlob(uri);
  if (!blob) return null;
  return await blob.arrayBuffer();
}

export async function createObjectUrlForUri(uri: string): Promise<string | null> {
  const blob = await readBinaryBlob(uri);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

export async function deleteBinaryFile(uri: string): Promise<void> {
  if (!uri) return;
  if (uri.startsWith('cap:')) {
    const fs = getCapacitorFilesystem();
    if (!fs) return;
    const [rawPath] = uri.slice(4).split('|');
    await fs.deleteFile({ path: rawPath, directory: 'DATA' }).catch(() => undefined);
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

export async function deleteItemCascade(itemId: string): Promise<void> {
  const item = await db.items.get(itemId);
  const pages = await db.capturedPages.where('itemId').equals(itemId).toArray();

  if (item?.fileUriOrUrl && !item.type.includes('yt')) {
    await deleteBinaryFile(item.fileUriOrUrl);
  }
  for (const page of pages) {
    await deleteBinaryFile(page.imageUri);
  }

  await db.transaction('rw', [db.items, db.capturedPages, db.readerStates, db.notes, db.blobs], async () => {
    await db.items.delete(itemId);
    await db.capturedPages.where('itemId').equals(itemId).delete();
    await db.readerStates.delete(itemId);
    await db.notes.where('itemId').equals(itemId).delete();
    await db.blobs.where('itemId').equals(itemId).delete();
  });
}
