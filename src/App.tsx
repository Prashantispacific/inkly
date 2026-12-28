import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { HardDriveDownload, RotateCcw } from 'lucide-react';
import {
  db,
  getAppSetting,
  setAppSetting,
  syncAllReaderThemes,
  type LibraryItem,
  type Note,
  type ReaderTheme,
} from './db/schema';
import { useLiveQuery } from './hooks/useLiveQuery';
import { ensureSeededLibrary } from './services/seedService';
import { deleteItemCascade } from './services/storageService';
import { relinkItemFile } from './services/backupService';
import { AudioPlayerProvider, useAudioPlayer } from './hooks/useAudioPlayer';
import { LibraryShelf, type SortMode, type ViewMode } from './components/library/LibraryShelf';
import { AddModal } from './components/library/AddModal';
import { CaptureModal } from './components/library/CaptureModal';
import { ItemEditModal } from './components/library/ItemEditModal';
import { BackupModal } from './components/library/BackupModal';
import { GlobalNotebook } from './components/notes/GlobalNotebook';
import { ReaderShell } from './components/reader/ReaderShell';
import { MediaPlayerView } from './components/media/MediaPlayerView';
import { AudioMiniPlayer } from './components/media/AudioMiniPlayer';

type TopTab = 'all' | 'reading' | 'media' | 'notes';

interface ActiveRoute {
  itemId: string;
  page?: number;
  seekSec?: number;
  focusNoteId?: string;
}

function parseHashRoute(): { tab: TopTab; route: ActiveRoute | null } {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash || hash === 'shelf') return { tab: 'all', route: null };
  if (hash === 'notes') return { tab: 'notes', route: null };
  if (hash === 'reading') return { tab: 'reading', route: null };
  if (hash === 'media-tab') return { tab: 'media', route: null };

  const [kind, rawId, query] = hash.split(/[/?]/);
  if ((kind === 'read' || kind === 'media') && rawId) {
    const params = new URLSearchParams(query || '');
    const pageParam = Number(params.get('p'));
    const seekParam = Number(params.get('t'));
    const noteParam = params.get('note') || undefined;
    return {
      tab: 'all',
      route: {
        itemId: decodeURIComponent(rawId),
        page: !Number.isNaN(pageParam) && pageParam > 0 ? pageParam : undefined,
        seekSec: !Number.isNaN(seekParam) && seekParam >= 0 ? seekParam : undefined,
        focusNoteId: noteParam,
      },
    };
  }
  return { tab: 'all', route: null };
}

function buildHashUrl(tab: TopTab, route: ActiveRoute | null, itemType?: LibraryItem['type']): string {
  if (route) {
    const isMedia = itemType === 'audio' || itemType === 'video' || itemType === 'yt';
    const prefix = isMedia ? 'media' : 'read';
    const params = new URLSearchParams();
    if (route.page) params.set('p', String(route.page));
    if (route.seekSec !== undefined) params.set('t', String(Math.floor(route.seekSec)));
    if (route.focusNoteId) params.set('note', route.focusNoteId);
    const qs = params.toString();
    return `#${prefix}/${encodeURIComponent(route.itemId)}${qs ? `?${qs}` : ''}`;
  }
  if (tab === 'notes') return '#notes';
  if (tab === 'reading') return '#reading';
  if (tab === 'media') return '#media-tab';
  return '#shelf';
}

function InklyShell() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TopTab>('all');
  const [route, setRoute] = useState<ActiveRoute | null>(null);
  const [globalTheme, setGlobalTheme] = useState<ReaderTheme>('kindle');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  const [addOpen, setAddOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureEditItem, setCaptureEditItem] = useState<LibraryItem | null>(null);
  const [editItem, setEditItem] = useState<LibraryItem | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LibraryItem | null>(null);
  const [deletedNoteUndo, setDeletedNoteUndo] = useState<Note | null>(null);
  const [relinkTarget, setRelinkTarget] = useState<LibraryItem | null>(null);

  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const audioPlayer = useAudioPlayer();

  useEffect(() => {
    Promise.all([
      ensureSeededLibrary().catch((err) => console.error('Seed error:', err)),
      getAppSetting<ReaderTheme>('globalTheme', 'kindle'),
      getAppSetting<SortMode>('librarySort', 'recent'),
      getAppSetting<ViewMode>('libraryView', 'grid'),
    ]).then(([, themeVal, sortVal, viewVal]) => {
      setGlobalTheme(themeVal);
      setSortMode(sortVal);
      setViewMode(viewVal);
      const initial = parseHashRoute();
      setTab(initial.tab);
      setRoute(initial.route);
      setReady(true);
    });
  }, []);

  // Sync browser back/forward navigation with hash
  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashRoute();
      setTab(next.tab);
      setRoute(next.route);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Android Capacitor hardware back button support
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    CapApp.addListener('backButton', () => {
      if (addOpen || captureOpen || backupOpen || editItem || confirmDelete) {
        setAddOpen(false);
        setCaptureOpen(false);
        setBackupOpen(false);
        setEditItem(null);
        setConfirmDelete(null);
      } else if (route) {
        window.location.hash = buildHashUrl(tab, null);
        setRoute(null);
      } else if (tab !== 'all') {
        setTab('all');
        window.location.hash = buildHashUrl('all', null);
      } else {
        CapApp.exitApp().catch(() => undefined);
      }
    })
      .then((h) => {
        if (disposed) {
          h.remove().catch(() => undefined);
        } else {
          handle = h;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      handle?.remove().catch(() => undefined);
    };
  }, [addOpen, captureOpen, backupOpen, editItem, confirmDelete, route, tab]);

  const items = useLiveQuery(() => db.items.toArray(), [] as LibraryItem[]);
  const notes = useLiveQuery(() => db.notes.toArray(), [] as Note[]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) for (const t of it.tags) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const activeItem = route ? items.find((i) => i.id === route.itemId) ?? null : null;
  const activeItemNotes = activeItem
    ? notes.filter((n) => n.itemId === activeItem.id)
    : [];
  const isMediaView =
    activeItem &&
    (activeItem.type === 'audio' || activeItem.type === 'video' || activeItem.type === 'yt');

  useLayoutEffect(() => {
    if (!activeItem || isMediaView) {
      document.documentElement.setAttribute('data-inkly-theme', globalTheme);
    }
  }, [globalTheme, activeItem, isMediaView]);

  const navigateTab = (nextTab: TopTab) => {
    setTab(nextTab);
    setRoute(null);
    window.location.hash = buildHashUrl(nextTab, null);
  };

  const openItem = (item: LibraryItem, extra?: Omit<ActiveRoute, 'itemId'>) => {
    if (item.missingBinary) {
      setRelinkTarget(item);
      relinkInputRef.current?.click();
      return;
    }
    db.items.update(item.id, { lastOpenedAt: Date.now() }).catch(() => undefined);
    const nextRoute: ActiveRoute = { itemId: item.id, ...extra };
    setRoute(nextRoute);
    window.location.hash = buildHashUrl(tab, nextRoute, item.type);
  };

  const closeActiveItem = () => {
    setRoute(null);
    window.location.hash = buildHashUrl(tab, null);
  };

  const handleJumpFromNote = (item: LibraryItem, note: Note) => {
    if (item.type === 'audio' || item.type === 'video' || item.type === 'yt') {
      const sec = Number(note.anchorValue) || note.anchorMeta?.startTime || 0;
      openItem(item, { seekSec: sec, focusNoteId: note.id });
    } else {
      const page =
        note.anchorMeta?.page ??
        (note.anchorType === 'page' ? Number(note.anchorValue) : undefined);
      openItem(item, {
        page: page && !Number.isNaN(page) ? page : undefined,
        focusNoteId: note.id,
      });
    }
  };

  const handleDeleteNoteWithUndo = useCallback(async (note: Note) => {
    await db.notes.delete(note.id);
    setDeletedNoteUndo(note);
    if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => {
      setDeletedNoteUndo(null);
      undoTimerRef.current = null;
    }, 5000);
  }, []);

  const handleUndoDeleteNote = async () => {
    if (!deletedNoteUndo) return;
    await db.notes.put(deletedNoteUndo);
    setDeletedNoteUndo(null);
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  };

  if (!ready) {
    return (
      <div className="min-h-screen bg-[var(--inkly-bg)] flex items-center justify-center text-sm font-mono text-[var(--inkly-muted)]">
        Opening Inkly...
      </div>
    );
  }

  const showMiniPlayer =
    Boolean(audioPlayer.activeItem) &&
    !(isMediaView && activeItem?.id === audioPlayer.activeItem?.id);

  return (
    <div data-inkly-theme={globalTheme} className="min-h-screen bg-[var(--inkly-bg)] text-[var(--inkly-ink)]">
      {activeItem ? (
        isMediaView ? (
          <MediaPlayerView
            item={activeItem}
            notes={activeItemNotes}
            initialSeekSeconds={route?.seekSec}
            onDeleteNote={handleDeleteNoteWithUndo}
            onBack={closeActiveItem}
          />
        ) : (
          <ReaderShell
            item={activeItem}
            notes={activeItemNotes}
            defaultTheme={globalTheme}
            initialPage={route?.page}
            initialFocusNoteId={route?.focusNoteId}
            miniPlayerActive={showMiniPlayer}
            onDeleteNote={handleDeleteNoteWithUndo}
            onBack={closeActiveItem}
          />
        )
      ) : (
        <div
          className={`min-h-screen pb-24 ${globalTheme === 'kindle' ? 'epaper-grain' : ''}`}
        >
          {/* Minimalist Top Header */}
          <header className="border-b border-[var(--inkly-border)] bg-[var(--inkly-bg)]/92 backdrop-blur sticky top-0 z-20">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 sm:py-4 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="order-1 flex items-baseline gap-2.5">
                <h1 className="font-serif text-2xl font-semibold tracking-tight">
                  Inkly
                  <span
                    aria-hidden="true"
                    className="inline-block w-1.5 h-1.5 rounded-full ml-0.5"
                    style={{ backgroundColor: 'var(--inkly-accent)' }}
                  />
                </h1>
                <span className="text-xs font-mono text-[var(--inkly-muted)] tabular-nums">
                  {items.length} {items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="order-2 sm:order-3 flex items-center gap-1.5 sm:gap-2">
                <div
                  role="radiogroup"
                  aria-label="Library theme"
                  className="inkly-pill-group inline-flex items-center p-0.5"
                >
                  {(
                    [
                      ['kindle', 'E-Paper'],
                      ['sepia', 'Sepia'],
                      ['oled', 'OLED'],
                    ] as [ReaderTheme, string][]
                  ).map(([val, label]) => {
                    const active = globalTheme === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          document.documentElement.setAttribute('data-inkly-theme', val);
                          setGlobalTheme(val);
                          setAppSetting('globalTheme', val);
                          syncAllReaderThemes(val).catch(() => undefined);
                        }}
                        className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors ${
                          active
                            ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] font-medium'
                            : 'text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  id="open-backup-modal-btn"
                  onClick={() => setBackupOpen(true)}
                  title="Backup & Restore"
                  aria-label="Backup and restore"
                  className="inline-flex items-center gap-1.5 p-2 sm:px-2.5 sm:py-1.5 text-xs text-[var(--inkly-muted)] border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Backup</span>
                </button>
              </div>

              <nav
                aria-label="Library sections"
                className="w-full sm:w-auto order-3 sm:order-2 sm:ml-auto flex items-center gap-1 text-xs font-medium overflow-x-auto"
              >
                {(
                  [
                    ['all', 'All'],
                    ['reading', 'Reading'],
                    ['media', 'Media'],
                    ['notes', `Notes (${notes.length})`],
                  ] as [TopTab, string][]
                ).map(([val, label]) => (
                  <button
                    key={val}
                    id={`nav-tab-${val}`}
                    type="button"
                    onClick={() => navigateTab(val)}
                    className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      tab === val
                        ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                        : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            </div>
          </header>

          <main className="max-w-5xl mx-auto px-4 sm:px-6 py-7">
            {tab === 'notes' ? (
              <GlobalNotebook
                items={items}
                notes={notes}
                onJumpToNote={handleJumpFromNote}
                onDeleteNote={handleDeleteNoteWithUndo}
              />
            ) : (
              <LibraryShelf
                items={items}
                notes={notes}
                filterTab={tab}
                sortMode={sortMode}
                viewMode={viewMode}
                onChangeSort={(m) => {
                  setSortMode(m);
                  setAppSetting('librarySort', m);
                }}
                onChangeView={(v) => {
                  setViewMode(v);
                  setAppSetting('libraryView', v);
                }}
                onOpenItem={(item) => openItem(item)}
                onEditItem={(item) => setEditItem(item)}
                onManageCapturePages={(item) => {
                  setCaptureEditItem(item);
                  setCaptureOpen(true);
                }}
                onRelinkItem={(item) => {
                  setRelinkTarget(item);
                  relinkInputRef.current?.click();
                }}
                onDeleteItem={(item) => setConfirmDelete(item)}
                onOpenAdd={() => setAddOpen(true)}
                onOpenCapture={() => {
                  setCaptureEditItem(null);
                  setCaptureOpen(true);
                }}
              />
            )}
          </main>
        </div>
      )}

      {/* Persistent Audio Mini-Player */}
      {showMiniPlayer && (
        <AudioMiniPlayer
          offsetForReaderFooter={Boolean(activeItem && !isMediaView)}
          onOpenFullAudio={(itemId) => {
            const target = items.find((i) => i.id === itemId);
            if (target) openItem(target);
          }}
        />
      )}

      {/* Undo Note Delete Snackbar */}
      {deletedNoteUndo && (
        <div
          role="status"
          className="fixed bottom-16 right-4 z-50 flex items-center gap-3 px-4 py-2.5 text-xs rounded-xl bg-[var(--inkly-ink)] text-[var(--inkly-bg)] shadow-xl"
        >
          <span>Note removed</span>
          <button
            type="button"
            onClick={handleUndoDeleteNote}
            className="inline-flex items-center gap-1 font-semibold underline"
          >
            <RotateCcw className="w-3 h-3" /> Undo
          </button>
        </div>
      )}

      {/* Hidden input for Relinking metadata-restored local files */}
      <input
        ref={relinkInputRef}
        type="file"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          const target = relinkTarget;
          e.target.value = '';
          setRelinkTarget(null);
          if (file && target) {
            const updated = await relinkItemFile(target.id, file);
            if (updated) openItem(updated);
          }
        }}
      />

      {/* Modals */}
      <AddModal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(item) => openItem(item)}
        onSwitchToCapture={() => {
          setCaptureEditItem(null);
          setCaptureOpen(true);
        }}
      />

      <CaptureModal
        isOpen={captureOpen}
        existingItem={captureEditItem}
        onClose={() => {
          setCaptureOpen(false);
          setCaptureEditItem(null);
        }}
        onCreated={(item) => openItem(item)}
      />

      <ItemEditModal
        item={editItem}
        existingTags={allTags}
        onClose={() => setEditItem(null)}
        onManageCapturePages={(item) => {
          setCaptureEditItem(item);
          setCaptureOpen(true);
        }}
        onRelinkFile={(item) => {
          setRelinkTarget(item);
          relinkInputRef.current?.click();
        }}
      />

      <BackupModal
        isOpen={backupOpen}
        itemCount={items.length}
        noteCount={notes.length}
        onClose={() => setBackupOpen(false)}
      />

      {/* Delete Confirmation Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="space-y-1">
              <h3 className="font-serif text-base font-semibold">Remove from Inkly?</h3>
              <p className="text-xs text-[var(--inkly-muted)]">
                “{confirmDelete.title}” and its anchored notes will be deleted from local storage.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3.5 py-1.5 text-xs text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmDelete;
                  setConfirmDelete(null);
                  if (audioPlayer.activeItem?.id === target.id) {
                    audioPlayer.stopAndClose();
                  }
                  if (route?.itemId === target.id) {
                    closeActiveItem();
                  }
                  await deleteItemCascade(target.id);
                }}
                className="px-3.5 py-1.5 text-xs font-medium bg-red-800 text-white rounded-lg hover:bg-red-900"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AudioPlayerProvider>
      <InklyShell />
    </AudioPlayerProvider>
  );
}
