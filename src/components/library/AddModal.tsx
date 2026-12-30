import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera, FileUp, Loader2, X, Youtube } from 'lucide-react';
import {
  db,
  DEFAULT_READER_STATE,
  getAppSetting,
  type ItemType,
  type LibraryItem,
  type ReaderTheme,
  type WishlistFormat,
} from '../../db/schema';
import { parseEpubArchive } from '../../engines/epubEngine';
import { detectPdfProfile, loadPdfDocument, renderPdfPageCanvas } from '../../engines/pdfEngine';
import { fetchYouTubeMeta, parseYouTubeStartSeconds } from '../../engines/youtube';
import { useBackHandler } from '../../hooks/useBackHandler';
import {
  saveBinaryFile,
  saveCanvasCoverThumbnail,
  saveImageBlobCoverThumbnail,
} from '../../services/storageService';
import { createId } from '../../utils/formatters';

export interface AddPrefill {
  title?: string;
  author?: string;
  tags?: string[];
  sourceUrl?: string;
  format?: WishlistFormat;
  wishlistId?: string;
}

interface AddModalProps {
  isOpen: boolean;
  prefill?: AddPrefill | null;
  onClose: () => void;
  onAdded: (item: LibraryItem) => void;
  onSwitchToCapture: () => void;
}

function inferItemType(file: File): ItemType | null {
  const name = file.name.toLowerCase();
  const mime = file.type.toLowerCase();
  if (name.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (name.endsWith('.epub') || mime === 'application/epub+zip') return 'epub';
  if (
    name.endsWith('.md') ||
    name.endsWith('.markdown') ||
    name.endsWith('.txt') ||
    mime === 'text/markdown' ||
    mime === 'text/plain'
  ) {
    return 'md';
  }
  if (name.endsWith('.html') || name.endsWith('.htm') || mime === 'text/html') return 'html';
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(name)) return 'audio';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(name)) return 'video';
  return null;
}

async function detectItemTypeFromBytes(file: File): Promise<ItemType | null> {
  const quick = inferItemType(file);
  if (quick) return quick;
  try {
    const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
    const textHead = new TextDecoder().decode(head).trim().toLowerCase();
    if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) {
      return 'pdf';
    }
    if (head[0] === 0x50 && head[1] === 0x4b && textHead.includes('application/epub+zip')) {
      return 'epub';
    }
    if (textHead.startsWith('<!doctype html') || textHead.startsWith('<html')) {
      return 'html';
    }
  } catch {
    // Ignore inspection error
  }
  return null;
}

function cleanTitleFromFilename(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function AddModal({
  isOpen,
  prefill = null,
  onClose,
  onAdded,
  onSwitchToCapture,
}: AddModalProps) {
  const [tab, setTab] = useState<'file' | 'youtube'>('file');
  const [tagsInput, setTagsInput] = useState('');
  const [ytUrl, setYtUrl] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string>('Indexing locally...');
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(isOpen, onClose, 250);

  useEffect(() => {
    if (!isOpen) {
      setTab('file');
      setTagsInput('');
      setYtUrl('');
      setYtTitle('');
      setError(null);
      setBusy(false);
      setDragActive(false);
      return;
    }
    if (prefill) {
      setTagsInput((prefill.tags ?? []).join(', '));
      if (prefill.format === 'yt' || (prefill.sourceUrl && /youtu(\.be|be\.com)/i.test(prefill.sourceUrl))) {
        setTab('youtube');
        setYtUrl(prefill.sourceUrl || '');
        setYtTitle(prefill.title || '');
      }
    }
  }, [isOpen, prefill]);

  if (!isOpen) return null;

  const parseTags = () =>
    tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

  const handleFiles = async (files: FileList | File[] | null) => {
    const selectedFiles = files ? Array.from(files) : [];
    if (selectedFiles.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const activeTheme = await getAppSetting<ReaderTheme>('globalTheme', 'kindle');
      const tags = parseTags();
      let lastAdded: LibraryItem | null = null;

      for (let idx = 0; idx < selectedFiles.length; idx++) {
        const file = selectedFiles[idx];
        setProgressMsg(
          selectedFiles.length > 1
            ? `Indexing ${idx + 1} of ${selectedFiles.length}: ${file.name}`
            : 'Indexing locally...'
        );
        const type = await detectItemTypeFromBytes(file);
        if (!type) {
          setError(`Unsupported file format: ${file.name}`);
          continue;
        }

        const itemId = createId('item');
        const fileId = createId('file');
        const uri = await saveBinaryFile(itemId, fileId, file, file.type);

        let title =
          selectedFiles.length === 1 && prefill?.title
            ? prefill.title
            : cleanTitleFromFilename(file.name);
        let author = selectedFiles.length === 1 ? prefill?.author : undefined;
        let isScanned = false;
        let preferCanvas = false;
        let totalUnits: number | undefined = type === 'md' || type === 'html' ? 1 : undefined;
        let coverUri: string | undefined;

        if (type === 'pdf') {
          try {
            const buffer = await file.arrayBuffer();
            const pdf = await loadPdfDocument(buffer);
            totalUnits = pdf.numPages;
            const profile = await detectPdfProfile(pdf);
            isScanned = profile.isScanned;
            preferCanvas = profile.preferCanvas;
            try {
              const p1 = await renderPdfPageCanvas(pdf, 1, 420);
              coverUri = await saveCanvasCoverThumbnail(itemId, p1, 280);
            } catch {
              // Non-fatal if cover render fails
            }
            pdf.destroy();
          } catch {
            // Defer detection if worker/parse hits an edge case
          }
        } else if (type === 'epub') {
          try {
            const buffer = await file.arrayBuffer();
            const parsed = parseEpubArchive(buffer);
            if (parsed.title && parsed.title !== 'Untitled EPUB' && !(selectedFiles.length === 1 && prefill?.title)) {
              title = parsed.title;
            }
            if (parsed.author && !author) {
              author = parsed.author;
            }
            totalUnits = parsed.spine.length;
            if (parsed.coverBlob) {
              coverUri = await saveImageBlobCoverThumbnail(itemId, parsed.coverBlob, 320);
            }
            parsed.dispose();
          } catch (epubErr) {
            setError(
              epubErr instanceof Error
                ? `Could not parse EPUB (${epubErr.message})`
                : 'Invalid EPUB file.'
            );
            continue;
          }
        }

        const now = Date.now();
        const item: LibraryItem = {
          id: itemId,
          title,
          author,
          type,
          fileUriOrUrl: uri,
          coverUri,
          mimeType:
            file.type ||
            (type === 'epub'
              ? 'application/epub+zip'
              : type === 'pdf'
              ? 'application/pdf'
              : undefined),
          fileSize: file.size,
          tags,
          isScanned,
          totalUnits,
          progress: 0,
          lastUnit: type === 'audio' || type === 'video' ? 0 : 1,
          createdAt: now,
          lastOpenedAt: now,
        };

        await db.items.put(item);
        if (type === 'pdf') {
          await db.readerStates.put({
            ...DEFAULT_READER_STATE,
            theme: activeTheme,
            autoCrop: true,
            itemId,
            epaperMode: preferCanvas ? 'canvas' : 'reflow',
          });
        } else if (type === 'epub' || type === 'md' || type === 'html' || type === 'book-capture') {
          await db.readerStates.put({
            ...DEFAULT_READER_STATE,
            theme: activeTheme,
            autoCrop: true,
            itemId,
          });
        }
        lastAdded = item;
      }

      if (lastAdded) {
        if (prefill?.wishlistId) {
          await db.wishlist.delete(prefill.wishlistId).catch(() => undefined);
        }
        onAdded(lastAdded);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import file.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const meta = await fetchYouTubeMeta(ytUrl);
      if (!meta) {
        setError('Please enter a valid YouTube link or 11-character video ID.');
        return;
      }
      const startSec = parseYouTubeStartSeconds(ytUrl);
      const now = Date.now();
      const item: LibraryItem = {
        id: createId('yt'),
        title: ytTitle.trim() || meta.title,
        author: prefill?.author || meta.author,
        type: 'yt',
        fileUriOrUrl: `https://www.youtube.com/watch?v=${meta.videoId}`,
        tags: parseTags(),
        progress: 0,
        lastUnit: startSec,
        createdAt: now,
        lastOpenedAt: now,
      };
      await db.items.put(item);
      if (prefill?.wishlistId) {
        await db.wishlist.delete(prefill.wishlistId).catch(() => undefined);
      }
      onAdded(item);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add YouTube video.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[1px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--inkly-border)]">
          <div>
            <h2 className="font-serif text-lg font-semibold">
              {prefill?.wishlistId ? 'Acquire to Library' : 'Add to Inkly'}
            </h2>
            {prefill?.title && (
              <p className="text-[11px] text-[var(--inkly-muted)] truncate">
                From wishlist: {prefill.title}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add dialog"
            className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-[var(--inkly-border)] px-5 gap-4 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('file')}
            className={`py-3 border-b-2 transition-colors ${
              tab === 'file'
                ? 'border-[var(--inkly-ink)] text-[var(--inkly-ink)]'
                : 'border-transparent text-[var(--inkly-muted)]'
            }`}
          >
            Local File
          </button>
          <button
            type="button"
            onClick={() => setTab('youtube')}
            className={`py-3 border-b-2 transition-colors ${
              tab === 'youtube'
                ? 'border-[var(--inkly-ink)] text-[var(--inkly-ink)]'
                : 'border-transparent text-[var(--inkly-muted)]'
            }`}
          >
            YouTube Video
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onSwitchToCapture();
            }}
            className="py-3 border-b-2 border-transparent text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)] inline-flex items-center gap-1.5 ml-auto"
          >
            <Camera className="w-3.5 h-3.5" />
            Physical Capture
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
              Shelves / Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="e.g. Hindi Lit, Philosophy, Lectures"
              className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
          </div>

          {tab === 'file' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-7 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[var(--inkly-ink)] bg-[var(--inkly-surface)]'
                  : 'border-[var(--inkly-border)] hover:border-[var(--inkly-muted)] bg-[var(--inkly-surface)]/40'
              }`}
            >
              <input
                ref={fileInputRef}
                data-testid="add-file-input"
                type="file"
                multiple
                accept={
                  Capacitor.isNativePlatform()
                    ? '*/*'
                    : '.pdf,.epub,.md,.markdown,.txt,.html,.htm,audio/*,video/*,application/epub+zip'
                }
                onChange={(e) => {
                  handleFiles(Array.from(e.target.files ?? []));
                  e.target.value = '';
                }}
                className="hidden"
              />
              {busy ? (
                <div className="flex flex-col items-center gap-2 text-sm text-[var(--inkly-muted)]">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--inkly-ink)]" />
                  <span>{progressMsg}</span>
                </div>
              ) : (
                <div className="space-y-2">
                  <FileUp className="w-7 h-7 mx-auto" />
                  <p className="text-sm font-medium">Drop files here or click to browse</p>
                  <p className="text-xs text-[var(--inkly-muted)]">
                    Supports `.epub`, `.pdf`, `.html`, `.md`, `.txt`, audio (`.mp3`, `.wav`, `.m4a`), and video (`.mp4`, `.webm`)
                  </p>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleAddYouTube} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
                  YouTube URL or Video ID
                </label>
                <input
                  type="text"
                  required
                  value={ytUrl}
                  onChange={(e) => setYtUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
                  Custom Title (optional — fetched via oEmbed if left blank)
                </label>
                <input
                  type="text"
                  value={ytTitle}
                  onChange={(e) => setYtTitle(e.target.value)}
                  placeholder="Lecture title"
                  className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 text-sm font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Youtube className="w-4 h-4" />}
                Save YouTube Item
              </button>
            </form>
          )}

          {error && (
            <p
              role="alert"
              className="text-xs text-red-700 bg-red-900/10 border border-red-900/20 rounded-lg px-3 py-2"
            >
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
