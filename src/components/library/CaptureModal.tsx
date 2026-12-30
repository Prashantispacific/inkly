import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Eye,
  ImagePlus,
  Loader2,
  RotateCw,
  Trash2,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import {
  db,
  DEFAULT_READER_STATE,
  getOrCreateReaderState,
  type CapturedPage,
  type LibraryItem,
} from '../../db/schema';
import { processCaptureBlob } from '../../engines/epaperCanvas';
import {
  deleteBinaryFile,
  readBinaryBlob,
  saveBinaryFile,
} from '../../services/storageService';
import { useBackHandler } from '../../hooks/useBackHandler';
import { createId } from '../../utils/formatters';

interface CaptureModalProps {
  isOpen: boolean;
  existingItem?: LibraryItem | null;
  onClose: () => void;
  onCreated: (item: LibraryItem) => void;
}

interface StagedPage {
  id: string;
  rawBlob: Blob;
  rawPreviewUrl: string;
  processedPreviewUrl: string;
  processedBlob: Blob;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  printedPageLabel: string;
  showOriginal: boolean;
  existingImageUri?: string;
}

export function CaptureModal({
  isOpen,
  existingItem = null,
  onClose,
  onCreated,
}: CaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stagedRef = useRef<StagedPage[]>([]);
  const pipelineDirtyRef = useRef(false);

  const [title, setTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('Book Scan');
  const [contrast, setContrast] = useState(1.45);
  const [autoCrop, setAutoCrop] = useState(true);
  const [epaperFilter, setEpaperFilter] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stagedPages, setStagedPages] = useState<StagedPage[]>([]);

  useBackHandler(isOpen, onClose, 250);

  stagedRef.current = stagedPages;

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const revokePages = (pages: StagedPage[]) => {
    for (const p of pages) {
      URL.revokeObjectURL(p.rawPreviewUrl);
      URL.revokeObjectURL(p.processedPreviewUrl);
    }
  };

  // Load existing captured pages when editing an existing book, or reset on close
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      revokePages(stagedRef.current);
      setStagedPages([]);
      setCameraError(null);
      setTitle('');
      setTagsInput('Book Scan');
      setContrast(1.45);
      setAutoCrop(true);
      setEpaperFilter(true);
      pipelineDirtyRef.current = false;
      return;
    }

    if (existingItem) {
      let cancelled = false;
      pipelineDirtyRef.current = false;
      setTitle(existingItem.title);
      setTagsInput(existingItem.tags.join(', '));
      Promise.all([
        getOrCreateReaderState(existingItem.id),
        db.capturedPages.where('itemId').equals(existingItem.id).sortBy('orderIndex'),
      ]).then(async ([st, rows]) => {
        if (cancelled) return;
        setContrast(st.contrast);
        setAutoCrop(st.autoCrop);
        setEpaperFilter(st.epaperFilter);
        const loaded: StagedPage[] = [];
        for (const row of rows) {
          const blob = await readBinaryBlob(row.imageUri);
          if (!blob || cancelled) continue;
          const rawUrl = URL.createObjectURL(blob);
          const procUrl = URL.createObjectURL(blob);
          loaded.push({
            id: row.id,
            rawBlob: blob,
            rawPreviewUrl: rawUrl,
            processedPreviewUrl: procUrl,
            processedBlob: blob,
            width: row.width ?? 900,
            height: row.height ?? 1200,
            rotation: 0,
            printedPageLabel: row.printedPageLabel || `p. ${row.orderIndex}`,
            showOriginal: false,
            existingImageUri: row.imageUri,
          });
        }
        if (!cancelled) setStagedPages(loaded);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [isOpen, existingItem]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      revokePages(stagedRef.current);
    };
  }, []);

  // Live re-process all staged pages whenever pipeline settings change
  useEffect(() => {
    if (!isOpen || !pipelineDirtyRef.current || stagedRef.current.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const current = stagedRef.current;
      if (current.length === 0) return;
      setProcessing(true);
      try {
        const updated: StagedPage[] = [];
        for (const page of current) {
          if (cancelled) return;
          const processed = await processCaptureBlob(
            page.rawBlob,
            contrast,
            autoCrop,
            epaperFilter,
            page.rotation
          );
          if (cancelled) return;
          URL.revokeObjectURL(page.processedPreviewUrl);
          updated.push({
            ...page,
            processedBlob: processed.blob,
            processedPreviewUrl: URL.createObjectURL(processed.blob),
            width: processed.width,
            height: processed.height,
            existingImageUri: undefined,
          });
        }
        if (!cancelled) setStagedPages(updated);
      } finally {
        if (!cancelled) setProcessing(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, contrast, autoCrop, epaperFilter]);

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
      setCameraError(
        'Camera unavailable or permission denied. Use "Add Page Photos" below to import page photos.'
      );
    }
  };

  const ingestRawBlob = async (raw: Blob) => {
    setProcessing(true);
    try {
      const processed = await processCaptureBlob(raw, contrast, autoCrop, epaperFilter, 0);
      const rawPreviewUrl = URL.createObjectURL(raw);
      const processedPreviewUrl = URL.createObjectURL(processed.blob);
      setStagedPages((prev) => [
        ...prev,
        {
          id: createId('cap'),
          rawBlob: raw,
          rawPreviewUrl,
          processedPreviewUrl,
          processedBlob: processed.blob,
          width: processed.width,
          height: processed.height,
          rotation: 0,
          printedPageLabel: `p. ${prev.length + 1}`,
          showOriginal: false,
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

  const rotatePage = async (id: string) => {
    const page = stagedPages.find((p) => p.id === id);
    if (!page) return;
    const nextRot = ((page.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    setProcessing(true);
    try {
      const processed = await processCaptureBlob(
        page.rawBlob,
        contrast,
        autoCrop,
        epaperFilter,
        nextRot
      );
      URL.revokeObjectURL(page.processedPreviewUrl);
      const nextUrl = URL.createObjectURL(processed.blob);
      setStagedPages((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                rotation: nextRot,
                processedBlob: processed.blob,
                processedPreviewUrl: nextUrl,
                width: processed.width,
                height: processed.height,
                existingImageUri: undefined,
              }
            : p
        )
      );
    } finally {
      setProcessing(false);
    }
  };

  const movePage = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= stagedPages.length) return;
    setStagedPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const removeStaged = (id: string) => {
    setStagedPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) {
        URL.revokeObjectURL(target.rawPreviewUrl);
        URL.revokeObjectURL(target.processedPreviewUrl);
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSaveBook = async () => {
    if (stagedPages.length === 0) return;
    setSaving(true);
    try {
      const itemId = existingItem?.id || createId('book');
      const now = Date.now();
      const totalSize = stagedPages.reduce((acc, p) => acc + p.processedBlob.size, 0);

      if (existingItem) {
        const oldPages = await db.capturedPages.where('itemId').equals(itemId).toArray();
        const keptUris = new Set(stagedPages.map((p) => p.existingImageUri).filter(Boolean));
        for (const old of oldPages) {
          if (!keptUris.has(old.imageUri)) {
            await deleteBinaryFile(old.imageUri);
          }
        }
        await db.capturedPages.where('itemId').equals(itemId).delete();
      }

      const capturedRows: CapturedPage[] = [];
      for (let i = 0; i < stagedPages.length; i++) {
        const page = stagedPages[i];
        const uri =
          page.existingImageUri ||
          (await saveBinaryFile(itemId, `${page.id}_${now}`, page.processedBlob, 'image/webp'));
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
        ...(existingItem ?? {
          id: itemId,
          type: 'book-capture',
          isScanned: true,
          progress: 0,
          lastUnit: 1,
          createdAt: now,
        }),
        title: title.trim() || `Captured Book (${new Date().toLocaleDateString()})`,
        fileUriOrUrl: capturedRows[0].imageUri,
        coverUri: capturedRows[0].imageUri,
        fileSize: totalSize,
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        totalUnits: capturedRows.length,
        lastUnit: existingItem ? Math.min(existingItem.lastUnit || 1, capturedRows.length) : 1,
        lastOpenedAt: now,
      };

      await db.transaction('rw', [db.items, db.capturedPages, db.readerStates], async () => {
        const currentReader = await db.readerStates.get(itemId);
        await db.items.put(item);
        await db.capturedPages.bulkPut(capturedRows);
        await db.readerStates.put({
          ...DEFAULT_READER_STATE,
          ...currentReader,
          itemId,
          contrast,
          autoCrop,
          epaperFilter,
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
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-2xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--inkly-border)]">
          <div>
            <h2 className="font-serif text-lg font-semibold">
              {existingItem ? 'Manage Captured Book Pages' : 'Physical Book Capture'}
            </h2>
            <p className="text-xs text-[var(--inkly-muted)]">
              Batch-snap or import page photos; rotate, reorder, and tune E-Paper thresholding live.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close capture modal"
            className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
                Book Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Bhartiya Darshan (Ch. 3)"
                className="w-full px-3 py-2 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
                Shelves / Tags
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
              />
            </div>
          </div>

          {/* Pipeline Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-xl text-xs">
            <label className="flex items-center gap-2">
              <span>Ink Contrast ({contrast.toFixed(2)})</span>
              <input
                type="range"
                min={1.0}
                max={2.2}
                step={0.05}
                value={contrast}
                onChange={(e) => {
                  pipelineDirtyRef.current = true;
                  setContrast(parseFloat(e.target.value));
                }}
                className="accent-[var(--inkly-ink)]"
              />
            </label>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={epaperFilter}
                  onChange={(e) => {
                    pipelineDirtyRef.current = true;
                    setEpaperFilter(e.target.checked);
                  }}
                  className="accent-[var(--inkly-ink)]"
                />
                E-Paper Ink
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCrop}
                  onChange={(e) => {
                    pipelineDirtyRef.current = true;
                    setAutoCrop(e.target.checked);
                  }}
                  className="accent-[var(--inkly-ink)]"
                />
                Auto-Crop
              </label>
            </div>
          </div>

          {/* Camera Viewfinder + Photo Gallery Import */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg"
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Snap Page ({stagedPages.length + 1})
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs border border-[var(--inkly-border)] rounded-lg text-[var(--inkly-muted)]"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    Stop Camera
                  </button>
                </>
              )}

              <button
                type="button"
                id="capture-add-photos-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={processing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)]"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Add Page Photos
              </button>
              <input
                ref={fileInputRef}
                data-testid="capture-file-input"
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  handlePhotoFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              {processing && (
                <span className="inline-flex items-center gap-1 text-xs text-[var(--inkly-muted)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Processing E-Paper scan...
                </span>
              )}
            </div>

            {cameraError && (
              <p className="text-xs text-[var(--inkly-muted)] bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg px-3 py-2">
                {cameraError}
              </p>
            )}

            <div
              className={
                cameraActive
                  ? 'relative rounded-xl overflow-hidden border border-[var(--inkly-border)] bg-black'
                  : 'hidden'
              }
            >
              <video ref={videoRef} playsInline muted className="w-full max-h-64 object-contain mx-auto" />
              <div className="pointer-events-none absolute inset-4 border border-dashed border-white/40 rounded-lg" />
            </div>
          </div>

          {/* Captured Staged Pages */}
          {stagedPages.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--inkly-muted)]">
                Captured Pages ({stagedPages.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {stagedPages.map((page, idx) => (
                  <div
                    key={page.id}
                    className="border border-[var(--inkly-border)] rounded-xl overflow-hidden bg-[var(--inkly-surface)]/50 flex flex-col"
                  >
                    <div className="relative bg-[var(--inkly-bg)]">
                      <img
                        src={page.showOriginal ? page.rawPreviewUrl : page.processedPreviewUrl}
                        alt={`Captured page ${idx + 1}`}
                        className="w-full h-36 object-contain p-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setStagedPages((prev) =>
                            prev.map((p) =>
                              p.id === page.id ? { ...p, showOriginal: !p.showOriginal } : p
                            )
                          )
                        }
                        title="Toggle Before / After preview"
                        aria-label="Toggle Before / After preview"
                        className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--inkly-elevated)]/90 border border-[var(--inkly-border)]"
                      >
                        <Eye className="w-2.5 h-2.5" />
                        {page.showOriginal ? 'Raw' : 'E-Ink'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-t border-[var(--inkly-border)]">
                      <input
                        type="text"
                        value={page.printedPageLabel}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStagedPages((prev) =>
                            prev.map((p) => (p.id === page.id ? { ...p, printedPageLabel: val } : p))
                          );
                        }}
                        aria-label={`Page ${idx + 1} label`}
                        className="w-16 text-[11px] font-mono bg-transparent border-b border-[var(--inkly-border)] focus:outline-none focus:border-[var(--inkly-ink)]"
                      />
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePage(idx, -1)}
                          title="Move earlier"
                          className="p-1 text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)] disabled:opacity-30"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === stagedPages.length - 1}
                          onClick={() => movePage(idx, 1)}
                          title="Move later"
                          className="p-1 text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)] disabled:opacity-30"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => rotatePage(page.id)}
                          title="Rotate 90°"
                          className="p-1 text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
                        >
                          <RotateCw className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStaged(page.id)}
                          className="p-1 text-[var(--inkly-muted)] hover:text-red-700"
                          title="Remove page"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-[var(--inkly-border)] bg-[var(--inkly-surface)]/50">
          <span className="text-xs text-[var(--inkly-muted)] font-mono">
            {stagedPages.length} {stagedPages.length === 1 ? 'page' : 'pages'} ready
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              id="capture-save-btn"
              disabled={stagedPages.length === 0 || saving || processing}
              onClick={handleSaveBook}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg disabled:opacity-40"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {existingItem ? 'Save Page Changes' : 'Save Captured Book'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
