import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  BookmarkCheck,
  BookOpen,
  HardDriveDownload,
  Headphones,
  Layers,
  MessageSquare,
  RotateCcw,
} from 'lucide-react';
import {
  db,
  DEFAULT_READER_STATE,
  getAppSetting,
  setAppSetting,
  syncAllReaderThemes,
  type ItemType,
  type LibraryItem,
  type Note,
  type ReaderTheme,
  type WishlistItem,
} from './db/schema';
import { parseEpubArchive } from './engines/epubEngine';
import { detectPdfProfile, loadPdfDocument, renderPdfPageCanvas } from './engines/pdfEngine';
import { BackHandlerProvider, useBackHandler } from './hooks/useBackHandler';
import { useLiveQuery } from './hooks/useLiveQuery';
import { ensureSeededLibrary } from './services/seedService';
import {
  deleteItemCascade,
  saveBinaryFile,
  saveCanvasCoverThumbnail,
  saveImageBlobCoverThumbnail,
} from './services/storageService';
import { relinkItemFile } from './services/backupService';
import { AudioPlayerProvider, useAudioPlayer } from './hooks/useAudioPlayer';
import { LibraryShelf, type SortMode, type ViewMode } from './components/library/LibraryShelf';
import { AddModal, type AddPrefill } from './components/library/AddModal';
import { CaptureModal } from './components/library/CaptureModal';
import { ItemEditModal } from './components/library/ItemEditModal';
import { BackupModal } from './components/library/BackupModal';
import { WishlistView } from './components/library/WishlistView';
import { WishlistModal } from './components/library/WishlistModal';
import { GlobalNotebook } from './components/notes/GlobalNotebook';
import { ReaderShell } from './components/reader/ReaderShell';
import { MediaPlayerView } from './components/media/MediaPlayerView';
import { AudioMiniPlayer } from './components/media/AudioMiniPlayer';
import { createId } from './utils/formatters';

type TopTab = 'all' | 'reading' | 'media' | 'wishlist' | 'notes';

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
  if (hash === 'wishlist') return { tab: 'wishlist', route: null };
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
  if (tab === 'wishlist') return '#wishlist';
  if (tab === 'reading') return '#reading';
  if (tab === 'media') return '#media-tab';
  return '#shelf';
}

function inferQuickFileType(file: File): ItemType | null {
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

function InklyShell({ exitToast }: { exitToast: boolean }) {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TopTab>('all');
  const [route, setRoute] = useState<ActiveRoute | null>(null);
  const [globalTheme, setGlobalTheme] = useState<ReaderTheme>('kindle');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  const [addOpen, setAddOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<AddPrefill | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureEditItem, setCaptureEditItem] = useState<LibraryItem | null>(null);
  const [editItem, setEditItem] = useState<LibraryItem | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [wishlistModalOpen, setWishlistModalOpen] = useState(false);
  const [editWishlistItem, setEditWishlistItem] = useState<WishlistItem | null>(null);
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

  const items = useLiveQuery(() => db.items.toArray(), [] as LibraryItem[]);
  const notes = useLiveQuery(() => db.notes.toArray(), [] as Note[]);
  const wishlist = useLiveQuery(() => db.wishlist.toArray(), [] as WishlistItem[]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) for (const t of it.tags) set.add(t);
    for (const w of wishlist) for (const t of w.tags) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items, wishlist]);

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

  const navigateTab = useCallback((nextTab: TopTab) => {
    setTab(nextTab);
    setRoute(null);
    window.location.hash = buildHashUrl(nextTab, null);
  }, []);

  const openItem = useCallback(
    (item: LibraryItem, extra?: Omit<ActiveRoute, 'itemId'>) => {
      if (item.missingBinary) {
        setRelinkTarget(item);
        relinkInputRef.current?.click();
        return;
      }
      db.items.update(item.id, { lastOpenedAt: Date.now() }).catch(() => undefined);
      const nextRoute: ActiveRoute = { itemId: item.id, ...extra };
      setRoute(nextRoute);
      window.location.hash = buildHashUrl(tab, nextRoute, item.type);
    },
    [tab]
  );

  const closeActiveItem = useCallback(() => {
    setRoute(null);
    window.location.hash = buildHashUrl(tab, null);
  }, [tab]);

  // BackHandler stack registrations
  useBackHandler(Boolean(confirmDelete), () => setConfirmDelete(null), 260);
  useBackHandler(Boolean(route), closeActiveItem, 100);
  useBackHandler(!route && tab !== 'all', () => navigateTab('all'), 50);

  const handleDropFilesOnShelf = useCallback(
    async (files: File[]) => {
      const theme = await getAppSetting<ReaderTheme>('globalTheme', 'kindle');
      let lastAdded: LibraryItem | null = null;
      for (const file of files) {
        const type = inferQuickFileType(file);
        if (!type) continue;
        const itemId = createId('item');
        const fileId = createId('file');
        const uri = await saveBinaryFile(itemId, fileId, file, file.type);
        let title = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        let author: string | undefined;
        let totalUnits: number | undefined = type === 'md' || type === 'html' ? 1 : undefined;
        let isScanned = false;
        let preferCanvas = false;
        let coverUri: string | undefined;

        if (type === 'pdf') {
          try {
            const pdf = await loadPdfDocument(await file.arrayBuffer());
            totalUnits = pdf.numPages;
            const profile = await detectPdfProfile(pdf);
            isScanned = profile.isScanned;
            preferCanvas = profile.preferCanvas;
            const p1 = await renderPdfPageCanvas(pdf, 1, 420).catch(() => null);
            if (p1) coverUri = await saveCanvasCoverThumbnail(itemId, p1, 280);
            pdf.destroy();
          } catch {
            // Non-fatal
          }
        } else if (type === 'epub') {
          try {
            const parsed = parseEpubArchive(await file.arrayBuffer());
            if (parsed.title && parsed.title !== 'Untitled EPUB') title = parsed.title;
            author = parsed.author;
            totalUnits = parsed.spine.length;
            if (parsed.coverBlob) {
              coverUri = await saveImageBlobCoverThumbnail(itemId, parsed.coverBlob, 320);
            }
            parsed.dispose();
          } catch {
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
          mimeType: file.type,
          fileSize: file.size,
          tags: [],
          isScanned,
          totalUnits,
          progress: 0,
          lastUnit: type === 'audio' || type === 'video' ? 0 : 1,
          createdAt: now,
          lastOpenedAt: now,
        };
        await db.items.put(item);
        if (type === 'pdf' || type === 'epub' || type === 'md' || type === 'html') {
          await db.readerStates.put({
            ...DEFAULT_READER_STATE,
            theme,
            itemId,
            epaperMode: type === 'pdf' && preferCanvas ? 'canvas' : 'reflow',
          });
        }
        lastAdded = item;
      }
      if (lastAdded) openItem(lastAdded);
    },
    [openItem]
  );

  const handleJumpFromNote = (item: LibraryItem, note: Note) => {
    if (item.type === 'audio' || item.type === 'video' || item.type === 'yt') {
      const sec = Number(note.anchorValue) || note.anchorMeta?.startTime || 0;
      openItem(item, { seekSec: sec, focusNoteId: note.id });
    } else {
      const page =
        item.type === 'epub'
          ? (note.anchorMeta?.chapterIndex !== undefined ? note.anchorMeta.chapterIndex + 1 : undefined)
          : note.anchorMeta?.page ??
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
      <div className="min-h-[100dvh] bg-[var(--inkly-bg)] flex items-center justify-center text-sm font-mono text-[var(--inkly-muted)]">
        Opening Inkly...
      </div>
    );
  }

  const showMiniPlayer =
    Boolean(audioPlayer.activeItem) &&
    !(isMediaView && activeItem?.id === audioPlayer.activeItem?.id);

  const navTabs: Array<{ id: TopTab; label: string; mobileLabel: string; Icon: typeof Layers }> = [
    { id: 'all', label: 'All', mobileLabel: 'Library', Icon: Layers },
    { id: 'reading', label: 'Reading', mobileLabel: 'Books', Icon: BookOpen },
    { id: 'media', label: 'Media', mobileLabel: 'Media', Icon: Headphones },
    {
      id: 'wishlist',
      label: wishlist.length > 0 ? `Wishlist (${wishlist.length})` : 'Wishlist',
      mobileLabel: 'Wishlist',
      Icon: BookmarkCheck,
    },
    {
      id: 'notes',
      label: `Notes (${notes.length})`,
      mobileLabel: 'Notes',
      Icon: MessageSquare,
    },
  ];

  return (
    <div data-inkly-theme={globalTheme} className="min-h-[100dvh] bg-[var(--inkly-bg)] text-[var(--inkly-ink)]">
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
          className={`min-h-[100dvh] pb-20 md:pb-10 ${globalTheme === 'kindle' ? 'epaper-grain' : ''}`}
        >
          {/* Clean Balanced Header (no backdrop-blur on header so mobile fixed bottom nav binds to viewport) */}
          <header className="border-b border-[var(--inkly-border)] bg-[var(--inkly-bg)] sticky top-0 z-20">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5 shrink-0">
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

              {/* Single Responsive Navigation Element: Center Top Pill on Desktop, Thumb Bottom Bar on Mobile */}
              <nav
                aria-label="Library sections"
                className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--inkly-border)] bg-[var(--inkly-elevated)]/96 backdrop-blur px-1.5 py-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] grid grid-cols-5 gap-0.5 md:static md:border-0 md:bg-transparent md:backdrop-blur-none md:p-0 md:flex md:items-center md:gap-1 text-xs font-medium"
              >
                {navTabs.map(({ id, label, mobileLabel, Icon }) => {
                  const active = tab === id;
                  return (
                    <button
                      key={id}
                      id={`nav-tab-${id}`}
                      type="button"
                      onClick={() => navigateTab(id)}
                      className={`flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 py-1 md:py-0 md:h-8 md:px-3 rounded-lg transition-colors whitespace-nowrap ${
                        active
                          ? 'text-[var(--inkly-accent)] md:bg-[var(--inkly-ink)] md:text-[var(--inkly-bg)] font-semibold md:font-medium'
                          : 'text-[var(--inkly-muted)] md:hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 md:hidden" />
                      <span className="text-[10px] md:hidden">{mobileLabel}</span>
                      <span className="hidden md:inline">{label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <div
                  role="radiogroup"
                  aria-label="Library theme"
                  className="inkly-pill-group h-8 inline-flex items-center p-0.5"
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
                        className={`h-full px-2 text-[11px] font-mono rounded-md transition-colors ${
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
                  title="Storage & Backup"
                  aria-label="Backup and restore"
                  className="inline-flex items-center justify-center gap-1.5 h-8 w-8 sm:w-auto sm:px-2.5 text-xs text-[var(--inkly-muted)] border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Backup</span>
                </button>
              </div>
            </div>
          </header>

          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
            {tab === 'notes' ? (
              <GlobalNotebook
                items={items}
                notes={notes}
                onJumpToNote={handleJumpFromNote}
                onDeleteNote={handleDeleteNoteWithUndo}
              />
            ) : tab === 'wishlist' ? (
              <WishlistView
                items={wishlist}
                onOpenAddModal={() => {
                  setEditWishlistItem(null);
                  setWishlistModalOpen(true);
                }}
                onEditItem={(wItem) => {
                  setEditWishlistItem(wItem);
                  setWishlistModalOpen(true);
                }}
                onAcquireToLibrary={(wItem) => {
                  setAddPrefill({
                    title: wItem.title,
                    author: wItem.author,
                    tags: wItem.tags,
                    sourceUrl: wItem.sourceUrl,
                    format: wItem.format,
                    wishlistId: wItem.id,
                  });
                  setAddOpen(true);
                }}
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
                onOpenAdd={() => {
                  setAddPrefill(null);
                  setAddOpen(true);
                }}
                onOpenCapture={() => {
                  setCaptureEditItem(null);
                  setCaptureOpen(true);
                }}
                onDropFiles={handleDropFilesOnShelf}
              />
            )}
          </main>
        </div>
      )}

      {/* Persistent Audio Mini-Player */}
      {showMiniPlayer && (
        <AudioMiniPlayer
          offsetForReaderFooter={Boolean(activeItem && !isMediaView)}
          offsetForMobileNav={!activeItem}
          onOpenFullAudio={(itemId) => {
            const target = items.find((i) => i.id === itemId);
            if (target) openItem(target);
          }}
        />
      )}

      {/* Double-back exit toast on Android root */}
      {exitToast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 text-xs font-mono rounded-full bg-[var(--inkly-ink)] text-[var(--inkly-bg)] shadow-xl"
        >
          Press back again to exit
        </div>
      )}

      {/* Undo Note Delete Snackbar */}
      {deletedNoteUndo && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-16 right-4 z-50 flex items-center gap-3 px-4 py-2.5 text-xs rounded-xl bg-[var(--inkly-ink)] text-[var(--inkly-bg)] shadow-xl"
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
        prefill={addPrefill}
        onClose={() => {
          setAddOpen(false);
          setAddPrefill(null);
        }}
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

      <WishlistModal
        isOpen={wishlistModalOpen}
        existingItem={editWishlistItem}
        existingTags={allTags}
        onClose={() => {
          setWishlistModalOpen(false);
          setEditWishlistItem(null);
        }}
      />

      <BackupModal
        isOpen={backupOpen}
        itemCount={items.length}
        noteCount={notes.length}
        wishlistCount={wishlist.length}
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
  const [exitToast, setExitToast] = useState(false);
  const lastBackAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const handleRootBack = useCallback(() => {
    const now = Date.now();
    if (now - lastBackAtRef.current < 1800) {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      setExitToast(false);
      CapApp.exitApp().catch(() => undefined);
    } else {
      lastBackAtRef.current = now;
      setExitToast(true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setExitToast(false);
        timerRef.current = null;
      }, 1800);
    }
  }, []);

  return (
    <BackHandlerProvider onRootBack={handleRootBack}>
      <AudioPlayerProvider>
        <InklyShell exitToast={exitToast} />
      </AudioPlayerProvider>
    </BackHandlerProvider>
  );
}
