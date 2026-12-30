import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Archive,
  BookCopy,
  CheckCircle2,
  Download,
  FileJson,
  HardDrive,
  Loader2,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useBackHandler } from '../../hooks/useBackHandler';
import {
  exportFullArchiveBackup,
  exportLibraryMetadataBackup,
  importBackupFile,
  type ImportBackupResult,
} from '../../services/backupService';
import { clearAppCaches, restoreSampleLibrary } from '../../services/seedService';
import { getLibraryStorageStats, type LibraryStorageStats } from '../../services/storageService';
import { exportAllNotesAsMarkdown } from '../../utils/exportNotes';
import { formatBytes } from '../../utils/formatters';

interface BackupModalProps {
  isOpen: boolean;
  itemCount: number;
  noteCount: number;
  wishlistCount?: number;
  onClose: () => void;
}

export function BackupModal({
  isOpen,
  itemCount,
  noteCount,
  wishlistCount = 0,
  onClose,
}: BackupModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<LibraryStorageStats | null>(null);

  useBackHandler(isOpen, onClose, 250);

  useEffect(() => {
    if (!isOpen) {
      setResultMsg(null);
      setErrorMsg(null);
      setBusy(null);
      return;
    }
    getLibraryStorageStats().then(setStorageStats).catch(() => undefined);
  }, [isOpen, itemCount]);

  if (!isOpen) return null;

  const handleImport = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setResultMsg(null);
    setBusy('import');
    try {
      const res: ImportBackupResult = await importBackupFile(file);
      const missingNote =
        res.missingBinaryCount > 0
          ? ` (${res.missingBinaryCount} local file(s) need relinking from the Shelf)`
          : '';
      setResultMsg(
        `Restored ${res.itemsImported} items, ${res.notesImported} notes${
          res.wishlistImported > 0 ? `, ${res.wishlistImported} wishlist items` : ''
        }, and ${res.capturesImported} captured pages${missingNote}.`
      );
      getLibraryStorageStats().then(setStorageStats).catch(() => undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to restore backup file.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-2xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--inkly-border)] shrink-0">
          <div>
            <h2 className="font-serif text-lg font-semibold">Storage, Index & Backup</h2>
            <p className="text-xs text-[var(--inkly-muted)]">
              {itemCount} library · {wishlistCount} wishlist · {noteCount} notes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backup dialog"
            className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs overflow-y-auto">
          {/* Local Space & Index Overview */}
          {storageStats && (
            <div className="p-3.5 rounded-xl border border-[var(--inkly-border)] bg-[var(--inkly-surface)]/55 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
                  <HardDrive className="w-3.5 h-3.5 text-[var(--inkly-accent)]" />
                  Local Space ({storageStats.backend === 'native' ? 'Device Storage' : storageStats.backend.toUpperCase()})
                </span>
                <span className="font-mono font-medium tabular-nums">
                  {formatBytes(storageStats.totalTrackedBytes) || '0 B'} indexed
                </span>
              </div>

              {storageStats.quotaEstimate && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-[var(--inkly-border)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            2,
                            Math.round(
                              (storageStats.quotaEstimate.usage / storageStats.quotaEstimate.quota) * 100
                            )
                          )
                        )}%`,
                        backgroundColor: 'var(--inkly-accent)',
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-[var(--inkly-muted)] tabular-nums">
                    <span>App Usage: {formatBytes(storageStats.quotaEstimate.usage) || '0 B'}</span>
                    <span>Available Quota: {formatBytes(storageStats.quotaEstimate.quota) || '—'}</span>
                  </div>
                </div>
              )}

              {Object.keys(storageStats.byType).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {Object.entries(storageStats.byType).map(([type, info]) => (
                    <span
                      key={type}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--inkly-elevated)] border border-[var(--inkly-border)]"
                    >
                      {type.toUpperCase()}: {info.count}
                      {info.bytes > 0 ? ` · ${formatBytes(info.bytes)}` : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* Exports */}
          <div className="space-y-2.5">
            <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
              Export Library
            </span>

            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={async () => {
                setBusy('zip');
                setErrorMsg(null);
                setResultMsg(null);
                try {
                  const savedPath = await exportFullArchiveBackup();
                  setResultMsg(
                    savedPath
                      ? `Saved portable archive to ${savedPath}.`
                      : 'Downloaded full portable archive (.inkly.zip).'
                  );
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'ZIP export failed.');
                } finally {
                  setBusy(null);
                }
              }}
              className="w-full flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--inkly-border)] bg-[var(--inkly-surface)]/70 hover:bg-[var(--inkly-surface)] text-left"
            >
              <div className="flex items-center gap-3">
                <Archive className="w-4 h-4 text-[var(--inkly-accent)] shrink-0" />
                <div>
                  <p className="font-medium text-sm">Full Portable Archive (.inkly.zip)</p>
                  <p className="text-[11px] text-[var(--inkly-muted)]">
                    Includes all PDFs, captures, audio, Markdown/HTML files, reader settings & notes
                  </p>
                </div>
              </div>
              {busy === 'zip' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Download className="w-4 h-4 shrink-0" />
              )}
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={async () => {
                  setBusy('json');
                  setErrorMsg(null);
                  setResultMsg(null);
                  try {
                    const savedPath = await exportLibraryMetadataBackup();
                    if (savedPath) {
                      setResultMsg(`Saved metadata backup to ${savedPath}.`);
                    }
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'JSON export failed.');
                  } finally {
                    setBusy(null);
                  }
                }}
                className="flex items-center gap-2 p-3 rounded-xl border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] text-left"
              >
                <FileJson className="w-4 h-4 shrink-0" />
                <div>
                  <p className="font-medium">Metadata (.inkly.json)</p>
                  <p className="text-[11px] text-[var(--inkly-muted)]">Notes & progress only</p>
                </div>
              </button>

              <button
                type="button"
                disabled={Boolean(busy) || noteCount === 0}
                onClick={exportAllNotesAsMarkdown}
                className="flex items-center gap-2 p-3 rounded-xl border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] text-left disabled:opacity-40"
              >
                <BookCopy className="w-4 h-4 shrink-0" />
                <div>
                  <p className="font-medium">All Notes (.md)</p>
                  <p className="text-[11px] text-[var(--inkly-muted)]">Readable Markdown</p>
                </div>
              </button>
            </div>
          </div>

          {/* Restore */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--inkly-border)]">
            <span className="block font-mono uppercase tracking-wider text-[11px] text-[var(--inkly-muted)]">
              Restore / Import Backup
            </span>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 p-4 rounded-xl border-2 border-dashed border-[var(--inkly-border)] hover:border-[var(--inkly-ink)] bg-[var(--inkly-surface)]/40"
            >
              {busy === 'import' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              <span className="font-medium">Choose .inkly.zip or .inkly.json backup file</span>
            </button>
            <input
              ref={fileInputRef}
              data-testid="backup-restore-input"
              type="file"
              accept={
                Capacitor.isNativePlatform()
                  ? '*/*'
                  : '.zip,.json,.inkly.json,.inkly.zip'
              }
              onChange={(e) => {
                handleImport(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>

          {/* Starter Library & Cache Maintenance */}
          <div className="pt-2 border-t border-[var(--inkly-border)] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium">Curated Starter Books</p>
                <p className="text-[11px] text-[var(--inkly-muted)]">
                  Restore any deleted starter books into your shelf
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={async () => {
                  setBusy('samples');
                  try {
                    await restoreSampleLibrary();
                    setResultMsg('Restored missing starter books.');
                  } finally {
                    setBusy(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Books
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium">App Asset Cache</p>
                <p className="text-[11px] text-[var(--inkly-muted)]">
                  Clear cached offline pages without deleting your library or notes
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={async () => {
                  setBusy('cache');
                  try {
                    const count = await clearAppCaches();
                    setResultMsg(
                      count > 0
                        ? `Cleared ${count} cached storage ${count === 1 ? 'bucket' : 'buckets'}.`
                        : 'Offline cache cleared.'
                    );
                  } finally {
                    setBusy(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] shrink-0"
              >
                Clear Cache
              </button>
            </div>
          </div>

          {resultMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[var(--inkly-surface)] border border-[var(--inkly-border)] text-[var(--inkly-ink)]">
              <CheckCircle2 className="w-4 h-4 text-[var(--inkly-accent)] shrink-0 mt-0.5" />
              <p>{resultMsg}</p>
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="p-3 rounded-xl bg-red-900/10 border border-red-900/25 text-red-700">
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
