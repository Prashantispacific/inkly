import { useRef, useState } from 'react';
import { Camera, FileUp, Loader2, X, Youtube } from 'lucide-react';
import { db, DEFAULT_READER_STATE, type ItemType, type LibraryItem } from '../../db/schema';
import { saveBinaryFile } from '../../services/storageService';
import { detectPdfProfile, loadPdfDocument } from '../../engines/pdfEngine';
import { fetchYouTubeMeta } from '../../engines/youtube';
import { createId } from '../../utils/formatters';

interface AddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdded: (item: LibraryItem) => void;
  onSwitchToCapture: () => void;
}

function inferItemType(file: File): ItemType | null {
  const name = file.name.toLowerCase();
  const mime = file.type.toLowerCase();
  if (name.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (name.endsWith('.md') || name.endsWith('.markdown') || name.endsWith('.txt') || mime === 'text/markdown' || mime === 'text/plain')
    return 'md';
  if (name.endsWith('.html') || name.endsWith('.htm') || mime === 'text/html') return 'html';
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(name)) return 'audio';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(name)) return 'video';
  return null;
}

function cleanTitleFromFilename(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function AddModal({ isOpen, onClose, onAdded, onSwitchToCapture }: AddModalProps) {
  const [tab, setTab] = useState<'file' | 'youtube'>('file');
  const [tagsInput, setTagsInput] = useState('');
  const [ytUrl, setYtUrl] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const parseTags = () =>
    tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const tags = parseTags();
      let lastAdded: LibraryItem | null = null;

      for (const file of Array.from(files)) {
        const type = inferItemType(file);
        if (!type) {
          setError(`Unsupported file format: ${file.name}`);
          continue;
        }

        const itemId = createId('item');
        const fileId = createId('file');
        const uri = await saveBinaryFile(itemId, fileId, file, file.type);

        let isScanned = false;
        let preferCanvas = false;
        let totalUnits: number | undefined = type === 'md' || type === 'html' ? 1 : undefined;

        if (type === 'pdf') {
          try {
            const buffer = await file.arrayBuffer();
            const pdf = await loadPdfDocument(buffer);
            totalUnits = pdf.numPages;
            const profile = await detectPdfProfile(pdf);
            isScanned = profile.isScanned;
            preferCanvas = profile.preferCanvas;
          } catch {
            // Defer detection if worker/parse hits an edge case
          }
        }

        const now = Date.now();
        const item: LibraryItem = {
          id: itemId,
          title: cleanTitleFromFilename(file.name),
          type,
          fileUriOrUrl: uri,
          mimeType: file.type,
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
            itemId,
            epaperMode: preferCanvas ? 'canvas' : 'reflow',
          });
        }
        lastAdded = item;
      }

      if (lastAdded) {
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
      const now = Date.now();
      const item: LibraryItem = {
        id: createId('yt'),
        title: ytTitle.trim() || meta.title,
        author: meta.author,
        type: 'yt',
        fileUriOrUrl: `https://www.youtube.com/watch?v=${meta.videoId}`,
        tags: parseTags(),
        progress: 0,
        lastUnit: 0,
        createdAt: now,
        lastOpenedAt: now,
      };
      await db.items.put(item);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#F4F1EA] border border-[#DDD7CB] rounded-2xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DDD7CB]">
          <h2 className="font-serif text-lg font-semibold text-[#222222]">Add to Inkly</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-[#DDD7CB] px-5 gap-4 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('file')}
            className={`py-3 border-b-2 transition-colors ${
              tab === 'file' ? 'border-[#222222] text-[#222222]' : 'border-transparent text-[#6B6860]'
            }`}
          >
            Local File
          </button>
          <button
            type="button"
            onClick={() => setTab('youtube')}
            className={`py-3 border-b-2 transition-colors ${
              tab === 'youtube' ? 'border-[#222222] text-[#222222]' : 'border-transparent text-[#6B6860]'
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
            className="py-3 border-b-2 border-transparent text-[#6B6860] hover:text-[#222222] inline-flex items-center gap-1.5 ml-auto"
          >
            <Camera className="w-3.5 h-3.5" />
            Physical Capture
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Shared Flat Tags Input */}
          <div>
            <label className="block text-xs font-medium text-[#6B6860] mb-1">
              Shelves / Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="e.g. Hindi Lit, Philosophy, Lectures"
              className="w-full px-3 py-2 text-sm bg-[#ECE8DF]/60 border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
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
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[#222222] bg-[#ECE8DF]'
                  : 'border-[#DDD7CB] hover:border-[#BDB6A8] bg-[#ECE8DF]/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.md,.markdown,.txt,.html,.htm,audio/*,video/*"
                onChange={(e) => handleFiles(e.target.files)}
                className="hidden"
              />
              {busy ? (
                <div className="flex flex-col items-center gap-2 text-sm text-[#6B6860]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#222222]" />
                  <span>Indexing locally...</span>
                </div>
              ) : (
                <div className="space-y-2">
                  <FileUp className="w-7 h-7 mx-auto text-[#222222]" />
                  <p className="text-sm font-medium text-[#222222]">
                    Drop files here or click to browse
                  </p>
                  <p className="text-xs text-[#6B6860]">
                    Supports `.pdf`, `.md`, `.html`, audio (`.mp3`, `.wav`, `.m4a`), and video (`.mp4`, `.webm`)
                  </p>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleAddYouTube} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6B6860] mb-1">
                  YouTube URL or Video ID
                </label>
                <input
                  type="text"
                  required
                  value={ytUrl}
                  onChange={(e) => setYtUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full px-3 py-2 text-sm bg-[#ECE8DF]/60 border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6860] mb-1">
                  Custom Title (optional — fetched via oEmbed if left blank)
                </label>
                <input
                  type="text"
                  value={ytTitle}
                  onChange={(e) => setYtTitle(e.target.value)}
                  placeholder="Lecture title"
                  className="w-full px-3 py-2 text-sm bg-[#ECE8DF]/60 border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 text-sm font-medium bg-[#222222] text-[#F4F1EA] rounded-lg hover:bg-[#333333] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Youtube className="w-4 h-4" />}
                Save YouTube Item
              </button>
            </form>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-800 bg-red-900/10 border border-red-900/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
