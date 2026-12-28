import { useEffect, useState } from 'react';
import { HardDriveDownload } from 'lucide-react';
import { db, type LibraryItem, type Note } from './db/schema';
import { useLiveQuery } from './hooks/useLiveQuery';
import { ensureSeededLibrary } from './services/seedService';
import { deleteItemCascade } from './services/storageService';
import { AudioPlayerProvider, useAudioPlayer } from './hooks/useAudioPlayer';
import { LibraryShelf } from './components/library/LibraryShelf';
import { AddModal } from './components/library/AddModal';
import { CaptureModal } from './components/library/CaptureModal';
import { GlobalNotebook } from './components/notes/GlobalNotebook';
import { ReaderShell } from './components/reader/ReaderShell';
import { MediaPlayerView } from './components/media/MediaPlayerView';
import { AudioMiniPlayer } from './components/media/AudioMiniPlayer';
import { exportLibraryMetadataBackup } from './utils/exportNotes';

type TopTab = 'all' | 'reading' | 'media' | 'notes';

interface ActiveRoute {
  itemId: string;
  page?: number;
  seekSec?: number;
  focusNoteId?: string;
}

function InklyShell() {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<TopTab>('all');
  const [route, setRoute] = useState<ActiveRoute | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LibraryItem | null>(null);

  const audioPlayer = useAudioPlayer();

  useEffect(() => {
    ensureSeededLibrary()
      .catch((err) => console.error('Seed error:', err))
      .finally(() => setReady(true));
  }, []);

  const items = useLiveQuery(() => db.items.toArray(), [] as LibraryItem[]);
  const notes = useLiveQuery(() => db.notes.toArray(), [] as Note[]);

  const activeItem = route ? items.find((i) => i.id === route.itemId) ?? null : null;
  const activeItemNotes = activeItem
    ? notes.filter((n) => n.itemId === activeItem.id)
    : [];

  const openItem = (item: LibraryItem, extra?: Omit<ActiveRoute, 'itemId'>) => {
    db.items.update(item.id, { lastOpenedAt: Date.now() }).catch(() => undefined);
    setRoute({ itemId: item.id, ...extra });
  };

  const handleJumpFromNote = (item: LibraryItem, note: Note) => {
    if (item.type === 'audio' || item.type === 'video' || item.type === 'yt') {
      const sec = Number(note.anchorValue) || note.anchorMeta?.startTime || 0;
      openItem(item, { seekSec: sec, focusNoteId: note.id });
    } else {
      const page =
        note.anchorMeta?.page ??
        (note.anchorType === 'page' ? Number(note.anchorValue) : undefined);
      openItem(item, { page: page && !Number.isNaN(page) ? page : undefined, focusNoteId: note.id });
    }
  };

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#F4F1EA] flex items-center justify-center text-sm font-mono text-[#6B6860]">
        Opening Inkly...
      </div>
    );
  }

  const isMediaView =
    activeItem &&
    (activeItem.type === 'audio' || activeItem.type === 'video' || activeItem.type === 'yt');

  const showMiniPlayer =
    Boolean(audioPlayer.activeItem) &&
    !(isMediaView && activeItem?.id === audioPlayer.activeItem?.id);

  return (
    <>
      {activeItem ? (
        isMediaView ? (
          <MediaPlayerView
            item={activeItem}
            notes={activeItemNotes}
            initialSeekSeconds={route?.seekSec}
            onBack={() => setRoute(null)}
          />
        ) : (
          <ReaderShell
            item={activeItem}
            notes={activeItemNotes}
            initialPage={route?.page}
            initialFocusNoteId={route?.focusNoteId}
            onBack={() => setRoute(null)}
          />
        )
      ) : (
        <div className="min-h-screen bg-[#F4F1EA] text-[#222222] epaper-grain pb-24">
          {/* Minimalist Top Header */}
          <header className="border-b border-[#DDD7CB] bg-[#F4F1EA]/90 backdrop-blur sticky top-0 z-20">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-baseline gap-2.5">
                  <h1 className="font-serif text-2xl font-semibold tracking-tight text-[#222222]">
                    Inkly
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-1.5 rounded-full bg-[#222222] ml-0.5"
                    />
                  </h1>
                  <span className="text-xs font-mono text-[#6B6860]">
                    {items.length} {items.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={exportLibraryMetadataBackup}
                  title="Backup library metadata & notes (.inkly.json)"
                  className="sm:hidden p-2 rounded-lg text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]"
                >
                  <HardDriveDownload className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-4">
                <nav
                  aria-label="Library sections"
                  className="flex items-center gap-1 text-xs font-medium overflow-x-auto"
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
                      onClick={() => setTab(val)}
                      className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        tab === val
                          ? 'bg-[#222222] text-[#F4F1EA]'
                          : 'text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </nav>

                <button
                  type="button"
                  onClick={exportLibraryMetadataBackup}
                  title="Backup library metadata & notes (.inkly.json)"
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#6B6860] border border-[#DDD7CB] rounded-lg hover:bg-[#ECE8DF] hover:text-[#222222]"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  Backup
                </button>
              </div>
            </div>
          </header>

          <main className="max-w-5xl mx-auto px-4 sm:px-6 py-7">
            {tab === 'notes' ? (
              <GlobalNotebook
                items={items}
                notes={notes}
                onJumpToNote={handleJumpFromNote}
              />
            ) : (
              <LibraryShelf
                items={items}
                notes={notes}
                filterTab={tab}
                onOpenItem={(item) => openItem(item)}
                onDeleteItem={(item) => setConfirmDelete(item)}
                onOpenAdd={() => setAddOpen(true)}
                onOpenCapture={() => setCaptureOpen(true)}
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

      {/* Modals */}
      <AddModal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={(item) => openItem(item)}
        onSwitchToCapture={() => setCaptureOpen(true)}
      />

      <CaptureModal
        isOpen={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onCreated={(item) => openItem(item)}
      />

      {/* Delete Confirmation Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#F4F1EA] border border-[#DDD7CB] rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="space-y-1">
              <h3 className="font-serif text-base font-semibold text-[#222222]">
                Remove from Inkly?
              </h3>
              <p className="text-xs text-[#6B6860]">
                “{confirmDelete.title}” and its anchored notes will be deleted from local storage.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3.5 py-1.5 text-xs text-[#6B6860] hover:text-[#222222]"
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
    </>
  );
}

export default function App() {
  return (
    <AudioPlayerProvider>
      <InklyShell />
    </AudioPlayerProvider>
  );
}
