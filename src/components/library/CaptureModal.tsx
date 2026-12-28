import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, Trash2, Video, VideoOff, X } from 'lucide-react';
import { db, DEFAULT_READER_STATE, type CapturedPage, type LibraryItem } from '../../db/schema';
import { processCaptureBlob } from '../../engines/epaperCanvas';
import { saveBinaryFile } from '../../services/storageService';
import { createId } from '../../utils/formatters';

interface CaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (item: LibraryItem) => void;
}

interface StagedPage {
  id: string;
  previewUrl: string;
  blob: Blob;
  width: number;
  height: number;
  printedPageLabel: string;
}

export function CaptureModal({ isOpen, onClose, onCreated }: CaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('Book Scan');
  const [contrast, setContrast] = useState(1.45);
  const [autoCrop, setAutoCrop] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stagedPages, setStagedPages] = useState<StagedPage[]>([]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      stagedPages.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      setStagedPages([]);
      setCameraError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError('Camera unavailable or permission denied. Use "Add Photos" below to import page photos.');
    }
  };

  const ingestRawBlob = async (raw: Blob) => {
    setProcessing(true);
    try {
      const processed = await processCaptureBlob(raw, contrast, autoCrop);
      const previewUrl = URL.createObjectURL(processed.blob);
      setStagedPages((prev) => [
        ...prev,
        {
          id: createId('cap'),
          previewUrl,
          blob: processed.blob,
          width: processed.width,
          height: processed.height,
          printedPageLabel: `p. ${prev.length + 1}`,
        },
      ]);
    } finally {
      setProcessing(false);
    }
  };

  const snapFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const rawBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92)
    );
    if (rawBlob) {
      await ingestRawBlob(rawBlob);
    }
  };

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      await ingestRawBlob(file);
    }
  };

  const removeStaged = (id: string) => {
    setStagedPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSaveBook = async () => {
    if (stagedPages.length === 0) return;
    setSaving(true);
    try {
      const itemId = createId('book');
      const now = Date.now();
      const totalSize = stagedPages.reduce((acc, p) => acc + p.blob.size, 0);

      const capturedRows: CapturedPage[] = [];
      for (let i = 0; i < stagedPages.length; i++) {
        const page = stagedPages[i];
        const uri = await saveBinaryFile(itemId, page.id, page.blob, 'image/webp');
        capturedRows.push({
          id: page.id,
          itemId,
          orderIndex: i + 1,
          printedPageLabel: page.printedPageLabel.trim() || `p. ${i + 1}`,
          imageUri: uri,
          width: page.width,
          height: page.height,
          createdAt: now + i,
        });
      }

      const item: LibraryItem = {
        id: itemId,
        title: title.trim() || `Captured Book (${new Date().toLocaleDateString()})`,
        type: 'book-capture',
        fileUriOrUrl: capturedRows[0].imageUri,
        fileSize: totalSize,
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        isScanned: true,
        totalUnits: capturedRows.length,
        progress: 0,
        lastUnit: 1,
        createdAt: now,
        lastOpenedAt: now,
      };

      await db.transaction('rw', [db.items, db.capturedPages, db.readerStates], async () => {
        await db.items.put(item);
        await db.capturedPages.bulkPut(capturedRows);
        await db.readerStates.put({
          ...DEFAULT_READER_STATE,
          itemId,
          contrast,
          autoCrop,
          epaperFilter: true,
        });
      });

      stopCamera();
      onCreated(item);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#F4F1EA] border border-[#DDD7CB] rounded-2xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#DDD7CB]">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#222222]">Physical Book Capture</h2>
            <p className="text-xs text-[#6B6860]">
              Batch-snap or import page photos; cleaned automatically via Inkly E-Paper thresholding.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B6860] hover:bg-[#ECE8DF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Book Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6B6860] mb-1">Book Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Bhartiya Darshan (Ch. 3)"
                className="w-full px-3 py-2 text-sm bg-[#ECE8DF]/60 border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6B6860] mb-1">Shelves / Tags</label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#ECE8DF]/60 border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
              />
            </div>
          </div>

          {/* Pipeline Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 bg-[#ECE8DF]/70 border border-[#DDD7CB] rounded-xl text-xs">
            <label className="flex items-center gap-2 text-[#222222]">
              <span>Ink Contrast ({contrast.toFixed(2)})</span>
              <input
                type="range"
                min={1.0}
                max={2.2}
                step={0.05}
                value={contrast}
                onChange={(e) => setContrast(parseFloat(e.target.value))}
                className="accent-[#222222]"
              />
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer text-[#222222]">
              <input
                type="checkbox"
                checked={autoCrop}
                onChange={(e) => setAutoCrop(e.target.checked)}
                className="accent-[#222222]"
              />
              Auto-crop borders
            </label>
          </div>

          {/* Camera Viewfinder + Photo Import */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg"
                >
                  <Video className="w-3.5 h-3.5" />
                  Start Batch Camera
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={snapFromCamera}
                    disabled={processing}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Snap Page ({stagedPages.length + 1})
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs border border-[#DDD7CB] rounded-lg text-[#6B6860]"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    Stop Camera
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={processing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#DDD7CB] rounded-lg hover:bg-[#ECE8DF]"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Add Page Photos
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                onChange={(e) => handlePhotoFiles(e.target.files)}
                className="hidden"
              />
              {processing && (
                <span className="inline-flex items-center gap-1 text-xs text-[#6B6860]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Cleaning E-Paper scan...
                </span>
              )}
            </div>

            {cameraError && (
              <p className="text-xs text-[#6B6860] bg-[#ECE8DF] border border-[#DDD7CB] rounded-lg px-3 py-2">
                {cameraError}
              </p>
            )}

            <div className={cameraActive ? 'relative rounded-xl overflow-hidden border border-[#DDD7CB] bg-black' : 'hidden'}>
              <video ref={videoRef} playsInline muted className="w-full max-h-64 object-contain mx-auto" />
              <div className="pointer-events-none absolute inset-4 border border-dashed border-[#F4F1EA]/40 rounded-lg" />
            </div>
          </div>

          {/* Captured Staged Pages */}
          {stagedPages.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#6B6860]">
                Captured Pages ({stagedPages.length})
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {stagedPages.map((page, idx) => (
                  <div
                    key={page.id}
                    className="border border-[#DDD7CB] rounded-lg overflow-hidden bg-[#ECE8DF]/40 flex flex-col"
                  >
                    <img
                      src={page.previewUrl}
                      alt={`Captured page ${idx + 1}`}
                      className="w-full h-36 object-contain bg-[#F4F1EA] p-1"
                    />
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-t border-[#DDD7CB]">
                      <input
                        type="text"
                        value={page.printedPageLabel}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStagedPages((prev) =>
                            prev.map((p) => (p.id === page.id ? { ...p, printedPageLabel: val } : p))
                          );
                        }}
                        className="w-20 text-[11px] font-mono bg-transparent border-b border-[#DDD7CB] focus:outline-none focus:border-[#222222]"
                      />
                      <button
                        type="button"
                        onClick={() => removeStaged(page.id)}
                        className="p-1 text-[#6B6860] hover:text-red-800"
                        title="Remove page"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[#DDD7CB] bg-[#ECE8DF]/50">
          <span className="text-xs text-[#6B6860] font-mono">
            {stagedPages.length} {stagedPages.length === 1 ? 'page' : 'pages'} ready
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[#6B6860] hover:text-[#222222]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={stagedPages.length === 0 || saving}
              onClick={handleSaveBook}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg disabled:opacity-40"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              Save Captured Book
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
