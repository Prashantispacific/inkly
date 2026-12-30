import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  BookText,
  Camera,
  Check,
  CheckSquare,
  Download,
  FileCode2,
  FileText,
  FileUp,
  Headphones,
  LayoutGrid,
  List,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Play,
  Search,
  Square,
  Tag,
  Trash2,
  Video,
  Youtube,
} from 'lucide-react';
import { db, type ItemType, type LibraryItem, type Note } from '../../db/schema';
import { useBackHandler } from '../../hooks/useBackHandler';
import { acquireObjectUrl, deleteItemCascade, releaseObjectUrl } from '../../services/storageService';
import { exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { formatBytes, formatSeconds } from '../../utils/formatters';

export type SortMode = 'recent' | 'title' | 'progress' | 'added';
export type ViewMode = 'grid' | 'list';
export type FormatFilter = 'all' | 'books' | 'docs' | 'scans' | 'media' | 'missing';

interface LibraryShelfProps {
  items: LibraryItem[];
  notes: Note[];
  filterTab: 'all' | 'reading' | 'media';
  sortMode: SortMode;
  viewMode: ViewMode;
  onChangeSort: (mode: SortMode) => void;
  onChangeView: (mode: ViewMode) => void;
  onOpenItem: (item: LibraryItem) => void;
  onEditItem: (item: LibraryItem) => void;
  onManageCapturePages: (item: LibraryItem) => void;
  onRelinkItem: (item: LibraryItem) => void;
  onDeleteItem: (item: LibraryItem) => void;
  onOpenAdd: () => void;
  onOpenCapture: () => void;
  onDropFiles?: (files: File[]) => void;
}

const TYPE_META: Record<
  ItemType,
  { label: string; Icon: typeof BookOpen; tintBg: string; tintFg: string }
> = {
  pdf: {
    label: 'PDF',
    Icon: BookOpen,
    tintBg: 'bg-stone-200/80 dark:bg-stone-900/80',
    tintFg: 'text-stone-800',
  },
  epub: {
    label: 'EPUB',
    Icon: BookText,
    tintBg: 'bg-amber-100/70',
    tintFg: 'text-amber-950',
  },
  md: {
    label: 'MD',
    Icon: FileText,
    tintBg: 'bg-emerald-100/55',
    tintFg: 'text-emerald-950',
  },
  html: {
    label: 'HTML',
    Icon: FileCode2,
    tintBg: 'bg-sky-100/60',
    tintFg: 'text-sky-950',
  },
  'book-capture': {
    label: 'SCAN',
    Icon: Camera,
    tintBg: 'bg-orange-100/60',
    tintFg: 'text-orange-950',
  },
  audio: {
    label: 'AUDIO',
    Icon: Headphones,
    tintBg: 'bg-zinc-200/75',
    tintFg: 'text-zinc-900',
  },
  video: {
    label: 'VIDEO',
    Icon: Video,
    tintBg: 'bg-zinc-200/75',
    tintFg: 'text-zinc-900',
  },
  yt: {
    label: 'YT',
    Icon: Youtube,
    tintBg: 'bg-rose-100/60',
    tintFg: 'text-rose-950',
  },
};

function CoverArtwork({
  item,
  size = 'card',
}: {
  item: LibraryItem;
  size?: 'card' | 'thumb' | 'hero';
}) {
  const [url, setUrl] = useState<string | null>(null);
  const { label, Icon } = TYPE_META[item.type] ?? TYPE_META.pdf;

  useEffect(() => {
    if (!item.coverUri) {
      setUrl(null);
      return;
    }
    let mounted = true;
    const uri = item.coverUri;
    acquireObjectUrl(uri).then((resolved) => {
      if (mounted) setUrl(resolved);
    });
    return () => {
      mounted = false;
      releaseObjectUrl(uri);
    };
  }, [item.coverUri]);

  if (size === 'thumb') {
    if (url) {
      return (
        <div className="w-10 h-14 rounded-md border border-[var(--inkly-border)] overflow-hidden bg-[var(--inkly-surface)] shrink-0 shadow-sm">
          <img src={url} alt="" className="w-full h-full object-cover" />
        </div>
      );
    }
    return (
      <div className="w-10 h-14 rounded-md border border-[var(--inkly-border)] bg-[var(--inkly-surface)] shrink-0 flex flex-col items-center justify-center gap-0.5 text-[var(--inkly-muted)]">
        <Icon className="w-3.5 h-3.5 text-[var(--inkly-ink)]" />
        <span className="text-[8px] font-mono tracking-wider">{label}</span>
      </div>
    );
  }

  if (url) {
    return (
      <div
        className="w-full aspect-[2/3] rounded-lg border border-[var(--inkly-border)] overflow-hidden bg-[var(--inkly-surface)] relative"
        style={{ boxShadow: 'var(--inkly-cover-shadow)' }}
      >
        <img src={url} alt="" className="w-full h-full object-cover" />
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-3 pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, rgba(0,0,0,0.16) 0%, rgba(255,255,255,0.08) 45%, transparent 100%)',
          }}
        />
      </div>
    );
  }

  // Bespoke typographic clothbound edition cover with editorial monogram when no image cover exists
  const isHero = size === 'hero';
  const words = item.title
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const monogram =
    words.length >= 2
      ? `${Array.from(words[0])[0] ?? ''}${Array.from(words[1])[0] ?? ''}`.toUpperCase()
      : (Array.from(words[0] ?? 'I').slice(0, 2).join('') || 'I').toUpperCase();

  return (
    <div
      aria-hidden="true"
      className="w-full aspect-[2/3] rounded-lg border border-[var(--inkly-border)] bg-[var(--inkly-surface)] relative overflow-hidden flex flex-col justify-between p-2.5 sm:p-3.5 select-none"
      style={{ boxShadow: 'var(--inkly-cover-shadow)' }}
    >
      {/* Subtle book spine crease */}
      <div
        className="absolute inset-y-0 left-0 w-2.5 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.02) 60%, transparent 100%)',
        }}
      />
      {/* Inner double hairline frame */}
      <div className="absolute inset-1.5 rounded border border-[var(--inkly-border)]/75 pointer-events-none" />

      <div className="relative z-[1] flex items-center justify-end text-[9px] font-mono text-[var(--inkly-muted)]">
        <Icon className="w-3.5 h-3.5 opacity-75" />
      </div>

      <div className="relative z-[1] my-auto flex flex-col items-center text-center gap-2 px-1">
        <span
          className={`font-serif font-semibold tracking-tight text-[var(--inkly-ink)] leading-none ${
            isHero ? 'text-lg' : 'text-2xl sm:text-3xl'
          }`}
        >
          {monogram}
        </span>
        <div className="w-6 h-[1.5px] bg-[var(--inkly-accent)]" />
        <div className="w-full space-y-1 opacity-30 pt-0.5">
          <div className="h-[1px] w-3/4 mx-auto bg-[var(--inkly-ink)]" />
          <div className="h-[1px] w-1/2 mx-auto bg-[var(--inkly-ink)]" />
        </div>
      </div>

      <div className="relative z-[1] pt-1 border-t border-[var(--inkly-border)]/60 flex items-center justify-between text-[8px] font-mono uppercase tracking-widest text-[var(--inkly-muted)]">
        <span>{label}</span>
        <span>Edition</span>
      </div>
    </div>
  );
}

export function LibraryShelf({
  items,
  notes,
  filterTab,
  sortMode,
  viewMode,
  onChangeSort,
  onChangeView,
  onOpenItem,
  onEditItem,
  onManageCapturePages,
  onRelinkItem,
  onDeleteItem,
  onOpenAdd,
  onOpenCapture,
  onDropFiles,
}: LibraryShelfProps) {
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [dragOverShelf, setDragOverShelf] = useState(false);

  // Batch multi-select mode
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchTagInput, setBatchTagInput] = useState('');

  useBackHandler(Boolean(openMenuId), () => setOpenMenuId(null), 290);
  useBackHandler(
    batchMode,
    () => {
      setBatchMode(false);
      setSelectedIds(new Set());
    },
    280
  );
  useBackHandler(
    selectedTag !== 'all' || formatFilter !== 'all' || searchQuery.trim() !== '',
    () => {
      setSelectedTag('all');
      setFormatFilter('all');
      setSearchQuery('');
    },
    60
  );

  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuId]);

  const noteCountByItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.itemId, (map.get(n.itemId) || 0) + 1);
    }
    return map;
  }, [notes]);

  const tabItems = useMemo(() => {
    return items.filter((item) => {
      const isMedia = item.type === 'audio' || item.type === 'video' || item.type === 'yt';
      if (filterTab === 'reading') return !isMedia;
      if (filterTab === 'media') return isMedia;
      return true;
    });
  }, [items, filterTab]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const item of tabItems) {
      for (const tag of item.tags) set.add(tag);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tabItems]);

  const missingCount = useMemo(
    () => tabItems.filter((i) => i.missingBinary).length,
    [tabItems]
  );

  const totalBytes = useMemo(
    () => tabItems.reduce((acc, i) => acc + (i.fileSize || 0), 0),
    [tabItems]
  );

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabItems
      .filter((item) => {
        if (selectedTag !== 'all' && !item.tags.includes(selectedTag)) return false;
        if (formatFilter === 'books' && item.type !== 'pdf' && item.type !== 'epub') return false;
        if (formatFilter === 'docs' && item.type !== 'html' && item.type !== 'md') return false;
        if (formatFilter === 'scans' && item.type !== 'book-capture') return false;
        if (
          formatFilter === 'media' &&
          item.type !== 'audio' &&
          item.type !== 'video' &&
          item.type !== 'yt'
        ) {
          return false;
        }
        if (formatFilter === 'missing' && !item.missingBinary) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          (item.author && item.author.toLowerCase().includes(q)) ||
          item.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortMode === 'title') return a.title.localeCompare(b.title);
        if (sortMode === 'progress') return b.progress - a.progress;
        if (sortMode === 'added') return b.createdAt - a.createdAt;
        return b.lastOpenedAt - a.lastOpenedAt;
      });
  }, [tabItems, selectedTag, formatFilter, searchQuery, sortMode]);

  const continueSpotlight = useMemo(() => {
    if (
      searchQuery.trim() ||
      selectedTag !== 'all' ||
      formatFilter !== 'all' ||
      filterTab === 'media'
    ) {
      return null;
    }
    const candidates = tabItems
      .filter((i) => !i.missingBinary && i.progress > 0 && i.progress < 0.99)
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    return candidates[0] ?? null;
  }, [tabItems, searchQuery, selectedTag, formatFilter, filterTab]);

  const renderUnitSummary = (item: LibraryItem) => {
    if (item.type === 'audio' || item.type === 'video') {
      const total = item.totalUnits ? ` / ${formatSeconds(item.totalUnits)}` : '';
      return `${formatSeconds(item.lastUnit)}${total}`;
    }
    if (item.type === 'yt') {
      return item.lastUnit > 0 ? `@ ${formatSeconds(item.lastUnit)}` : 'Ready';
    }
    if (item.type === 'epub' && item.totalUnits && item.totalUnits > 1) {
      return `Ch. ${Math.max(1, item.lastUnit)} / ${item.totalUnits}`;
    }
    if (item.totalUnits && item.totalUnits > 1) {
      return `p. ${Math.max(1, item.lastUnit)} / ${item.totalUnits}`;
    }
    return item.type === 'html' ? 'Article' : item.type === 'md' ? 'Document' : 'Book';
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyBatchTag = async () => {
    const tag = batchTagInput.trim();
    if (!tag || selectedIds.size === 0) return;
    for (const id of selectedIds) {
      const it = items.find((i) => i.id === id);
      if (it && !it.tags.includes(tag)) {
        await db.items.update(id, { tags: [...it.tags, tag] });
      }
    }
    setBatchTagInput('');
    setBatchMode(false);
    setSelectedIds(new Set());
  };

  const deleteBatchSelected = async () => {
    for (const id of selectedIds) {
      await deleteItemCascade(id);
    }
    setBatchMode(false);
    setSelectedIds(new Set());
  };

  const renderItemMenu = (item: LibraryItem) => {
    const isOpen = openMenuId === item.id;
    return (
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => setOpenMenuId(isOpen ? null : item.id)}
          aria-label={`Actions for ${item.title}`}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {isOpen && (
          <div
            role="menu"
            className="absolute right-0 top-8 z-30 w-48 rounded-xl border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] shadow-xl py-1.5 text-xs"
          >
            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onEditItem(item);
              }}
              className="w-full px-3 py-2 flex items-center gap-2 hover:bg-[var(--inkly-surface)] text-left"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit Details & Shelves
            </button>

            {item.type === 'book-capture' && (
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  onManageCapturePages(item);
                }}
                className="w-full px-3 py-2 flex items-center gap-2 hover:bg-[var(--inkly-surface)] text-left"
              >
                <Camera className="w-3.5 h-3.5" />
                Manage Pages
              </button>
            )}

            {item.missingBinary && (
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  onRelinkItem(item);
                }}
                className="w-full px-3 py-2 flex items-center gap-2 hover:bg-[var(--inkly-surface)] text-[var(--inkly-accent)] text-left"
              >
                <FileUp className="w-3.5 h-3.5" />
                Relink Local File
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                exportItemNotesAsMarkdown(item.id);
              }}
              className="w-full px-3 py-2 flex items-center gap-2 hover:bg-[var(--inkly-surface)] text-left"
            >
              <Download className="w-3.5 h-3.5" />
              Export Notes (.md)
            </button>

            <div className="my-1 border-t border-[var(--inkly-border)]" />

            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onDeleteItem(item);
              }}
              className="w-full px-3 py-2 flex items-center gap-2 hover:bg-red-900/10 text-red-700 text-left"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove from Library
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="Library shelf"
      onDragOver={(e) => {
        if (onDropFiles && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOverShelf(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOverShelf(false);
      }}
      onDrop={(e) => {
        if (!onDropFiles) return;
        const dropped = Array.from(e.dataTransfer.files ?? []);
        if (dropped.length > 0) {
          e.preventDefault();
          setDragOverShelf(false);
          onDropFiles(dropped);
        }
      }}
      className="space-y-5 pb-28 relative"
    >
      {dragOverShelf && (
        <div className="fixed inset-4 z-50 rounded-2xl border-2 border-dashed border-[var(--inkly-accent)] bg-[var(--inkly-bg)]/92 backdrop-blur flex flex-col items-center justify-center gap-2 pointer-events-none">
          <FileUp className="w-9 h-9 text-[var(--inkly-accent)]" />
          <p className="font-serif text-lg font-semibold">Drop files to index into Inkly</p>
          <p className="text-xs text-[var(--inkly-muted)]">
            EPUB, PDF, HTML, Markdown, Audio, or Video
          </p>
        </div>
      )}

      {/* Aligned h-9 Search + Filter + Sort + View + Actions Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-md">
          <Search className="w-4 h-4 text-[var(--inkly-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="library-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, author, or shelf..."
            className="w-full h-9 pl-9 pr-3 text-sm bg-[var(--inkly-surface)]/80 border border-[var(--inkly-border)] rounded-lg text-[var(--inkly-ink)] placeholder:text-[var(--inkly-muted)]/75 focus:outline-none focus:border-[var(--inkly-ink)] transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as FormatFilter)}
            className="inkly-select h-9 pl-3 text-xs"
          >
            <option value="all">All Formats</option>
            <option value="books">Books (EPUB · PDF)</option>
            <option value="docs">HTML & Markdown</option>
            <option value="scans">Book Captures</option>
            <option value="media">Audio & Video</option>
            {missingCount > 0 && <option value="missing">Missing ({missingCount})</option>}
          </select>

          <select
            aria-label="Sort library"
            value={sortMode}
            onChange={(e) => onChangeSort(e.target.value as SortMode)}
            className="inkly-select h-9 pl-3 text-xs"
          >
            <option value="recent">Last Opened</option>
            <option value="title">Title A–Z</option>
            <option value="progress">Progress</option>
            <option value="added">Recently Added</option>
          </select>

          <div className="inkly-pill-group h-9 flex items-center overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeView('grid')}
              aria-label="Grid view"
              className={`h-full w-9 flex items-center justify-center ${
                viewMode === 'grid'
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeView('list')}
              aria-label="Compact list view"
              className={`h-full w-9 flex items-center justify-center ${
                viewMode === 'list'
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setBatchMode((v) => !v);
              setSelectedIds(new Set());
            }}
            title="Select multiple items"
            className={`h-9 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium border rounded-lg transition-colors ${
              batchMode
                ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                : 'border-[var(--inkly-border)] text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Select</span>
          </button>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              id="quick-capture-btn"
              type="button"
              onClick={onOpenCapture}
              className="flex-1 sm:flex-initial h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)] transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              Capture Book
            </button>
            <button
              id="open-add-modal-btn"
              type="button"
              onClick={onOpenAdd}
              className="flex-1 sm:flex-initial h-9 inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              + Add Item
            </button>
          </div>
        </div>
      </div>

      {/* Single-line Scrollable Flat Shelf Tags + Index Space Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {allTags.length > 0 ? (
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 max-w-full"
            role="tablist"
            aria-label="Shelves"
          >
            <Tag className="w-3.5 h-3.5 text-[var(--inkly-muted)] shrink-0 mr-0.5" />
            <button
              type="button"
              onClick={() => setSelectedTag('all')}
              className={`h-7 px-2.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedTag === 'all'
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
              }`}
            >
              All Shelves
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag === selectedTag ? 'all' : tag)}
                className={`h-7 px-2.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedTag === tag
                    ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                    : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--inkly-muted)] tabular-nums shrink-0">
          <span>
            {visibleItems.length}/{tabItems.length} indexed
          </span>
          {totalBytes > 0 && <span>· {formatBytes(totalBytes)}</span>}
          {missingCount > 0 && (
            <button
              type="button"
              onClick={() => setFormatFilter(formatFilter === 'missing' ? 'all' : 'missing')}
              className="text-[var(--inkly-accent)] underline"
            >
              {missingCount} missing
            </button>
          )}
        </div>
      </div>

      {/* Continue Reading Spotlight */}
      {continueSpotlight && (
        <div
          onClick={() => onOpenItem(continueSpotlight)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenItem(continueSpotlight);
            }
          }}
          className="cursor-pointer border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] hover:border-[var(--inkly-border-strong)] rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3.5 transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="w-12 sm:w-14 shrink-0">
              <CoverArtwork item={continueSpotlight} size="hero" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--inkly-accent)]">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--inkly-accent)' }}
                />
                Continue Reading
              </span>
              <h2 className="font-serif text-base sm:text-lg font-semibold leading-snug line-clamp-1">
                {continueSpotlight.title}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--inkly-muted)]">
                {continueSpotlight.author && (
                  <span className="truncate max-w-[200px]">{continueSpotlight.author}</span>
                )}
                <span className="font-mono text-[11px] tabular-nums">
                  {renderUnitSummary(continueSpotlight)} · {Math.round(continueSpotlight.progress * 100)}%
                </span>
              </div>
              <div className="h-[2px] w-full max-w-xs bg-[var(--inkly-border)] rounded-full overflow-hidden">
                <div
                  className="h-full"
                  style={{
                    width: `${Math.min(100, Math.round(continueSpotlight.progress * 100))}%`,
                    backgroundColor: 'var(--inkly-accent)',
                  }}
                />
              </div>
            </div>
          </div>

          <span className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 sm:px-4 text-xs font-medium rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)]">
            <Play className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Resume</span>
          </span>
        </div>
      )}

      {/* Items Grid or Space-Efficient Index List */}
      {visibleItems.length === 0 ? (
        <div className="border border-dashed border-[var(--inkly-border)] rounded-2xl py-16 px-6 text-center space-y-3 bg-[var(--inkly-surface)]/40">
          <p className="font-serif text-lg">Your shelf is quiet.</p>
          <p className="text-sm text-[var(--inkly-muted)] max-w-sm mx-auto">
            Drop or add an EPUB, PDF, HTML book, Markdown note, physical book capture, audio track, or YouTube lecture.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={onOpenAdd}
              className="h-9 px-4 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg"
            >
              + Add to Library
            </button>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <div className="border border-[var(--inkly-border)] rounded-xl divide-y divide-[var(--inkly-border)] bg-[var(--inkly-elevated)]">
          {visibleItems.map((item) => {
            const { label } = TYPE_META[item.type] ?? TYPE_META.pdf;
            const noteCount = noteCountByItem.get(item.id) || 0;
            const pct = Math.min(100, Math.max(0, Math.round(item.progress * 100)));
            const isSelected = selectedIds.has(item.id);

            return (
              <div
                key={item.id}
                onClick={() => {
                  if (batchMode) toggleSelected(item.id);
                  else if (item.missingBinary) onRelinkItem(item);
                  else onOpenItem(item);
                }}
                className={`flex items-center justify-between gap-3 px-3.5 sm:px-4 py-3 hover:bg-[var(--inkly-surface)]/55 cursor-pointer transition-colors ${
                  isSelected ? 'bg-[var(--inkly-surface)]' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {batchMode && (
                    <span className="shrink-0 text-[var(--inkly-accent)]">
                      {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-[var(--inkly-muted)]" />}
                    </span>
                  )}
                  <CoverArtwork item={item} size="thumb" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-serif text-sm font-semibold truncate">{item.title}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--inkly-muted)]">
                      {item.author && <span className="truncate max-w-[180px]">{item.author}</span>}
                      <span className="font-mono tabular-nums">
                        {renderUnitSummary(item)} · {pct}%
                      </span>
                      {item.tags.length > 0 && (
                        <span className="hidden md:inline truncate text-[10px]">
                          · {item.tags.slice(0, 2).join(', ')}
                        </span>
                      )}
                    </div>
                    {pct > 0 && (
                      <div className="h-[2px] w-28 bg-[var(--inkly-border)] rounded-full overflow-hidden">
                        <div
                          className="h-full"
                          style={{ width: `${pct}%`, backgroundColor: 'var(--inkly-accent)' }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.fileSize ? (
                    <span className="hidden sm:inline text-[10px] font-mono text-[var(--inkly-muted)] tabular-nums">
                      {formatBytes(item.fileSize)}
                    </span>
                  ) : null}
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--inkly-border)] bg-[var(--inkly-surface)]">
                    {label}
                  </span>
                  {noteCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--inkly-muted)]">
                      <MessageSquare className="w-3 h-3 text-[var(--inkly-accent)]" />
                      {noteCount}
                    </span>
                  )}
                  {!batchMode && renderItemMenu(item)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-4 gap-y-6">
          {visibleItems.map((item) => {
            const { label } = TYPE_META[item.type] ?? TYPE_META.pdf;
            const noteCount = noteCountByItem.get(item.id) || 0;
            const pct = Math.min(100, Math.max(0, Math.round(item.progress * 100)));
            const isSelected = selectedIds.has(item.id);

            return (
              <article
                key={item.id}
                className={`group flex flex-col justify-between transition-transform duration-150 ${
                  isSelected ? 'ring-2 ring-[var(--inkly-accent)] rounded-xl p-1 -m-1' : ''
                }`}
              >
                  {/* Cover + Title + Author clickable trigger (menu kept outside role=button) */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (batchMode) toggleSelected(item.id);
                      else if (item.missingBinary) onRelinkItem(item);
                      else onOpenItem(item);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (batchMode) toggleSelected(item.id);
                        else if (item.missingBinary) onRelinkItem(item);
                        else onOpenItem(item);
                      }
                    }}
                    className="cursor-pointer focus:outline-none space-y-2.5"
                  >
                    {/* Cover Container */}
                    <div className="relative group-hover:-translate-y-0.5 transition-transform duration-150">
                      <CoverArtwork item={item} size="card" />

                      {/* Top Format Badge */}
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[9px] font-mono font-medium tracking-wider uppercase rounded bg-[var(--inkly-elevated)]/92 text-[var(--inkly-ink)] border border-[var(--inkly-border)] backdrop-blur-sm">
                        {label}
                      </span>

                      {/* Notes or Batch Checkbox */}
                      {batchMode ? (
                        <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-[var(--inkly-elevated)]/95 border border-[var(--inkly-border)] flex items-center justify-center">
                          {isSelected ? (
                            <CheckSquare className="w-3.5 h-3.5 text-[var(--inkly-accent)]" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-[var(--inkly-muted)]" />
                          )}
                        </span>
                      ) : (
                        noteCount > 0 && (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--inkly-elevated)]/92 text-[var(--inkly-ink)] border border-[var(--inkly-border)] tabular-nums backdrop-blur-sm">
                            <MessageSquare className="w-2.5 h-2.5 text-[var(--inkly-accent)]" />
                            {noteCount}
                          </span>
                        )
                      )}

                      {/* Bottom Cover Progress Hairline */}
                      {pct > 0 && (
                        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/15 rounded-b-lg overflow-hidden">
                          <div
                            className="h-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: 'var(--inkly-accent)',
                            }}
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <h2 className="font-serif text-[13px] sm:text-sm leading-snug font-semibold line-clamp-2 group-hover:underline decoration-[var(--inkly-muted)] underline-offset-4">
                        {item.title}
                      </h2>
                      {item.author && (
                        <p className="text-[11px] text-[var(--inkly-muted)] truncate mt-0.5">
                          {item.author}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Metadata & Actions Row (outside role=button to avoid nested controls) */}
                  <div className="pt-1 flex items-center justify-between gap-1 text-[10px] font-mono text-[var(--inkly-muted)] tabular-nums">
                    {item.missingBinary ? (
                      <button
                        type="button"
                        onClick={() => onRelinkItem(item)}
                        className="inline-flex items-center gap-1 text-[10px] font-mono text-[var(--inkly-accent)] truncate"
                      >
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        Relink file
                      </button>
                    ) : (
                      <span className="truncate">
                        {renderUnitSummary(item)} · {pct}%
                      </span>
                    )}
                    {!batchMode && <div className="shrink-0 -mr-1">{renderItemMenu(item)}</div>}
                  </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Batch Multi-Select Action Bar */}
      {batchMode && selectedIds.size > 0 && (
        <div className="fixed bottom-16 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-xl bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] shadow-2xl rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <span className="font-mono font-medium">
            {selectedIds.size} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={batchTagInput}
                onChange={(e) => setBatchTagInput(e.target.value)}
                placeholder="Add shelf tag..."
                className="h-8 w-32 px-2.5 text-xs bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
              />
              <button
                type="button"
                onClick={applyBatchTag}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)] font-medium"
              >
                <Check className="w-3 h-3" />
                Tag
              </button>
            </div>
            <button
              type="button"
              onClick={deleteBatchSelected}
              className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-red-800 text-white font-medium hover:bg-red-900"
            >
              <Trash2 className="w-3 h-3" />
              Remove
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
