import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Camera,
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
  Tag,
  Trash2,
  Video,
  Youtube,
} from 'lucide-react';
import type { ItemType, LibraryItem, Note } from '../../db/schema';
import { acquireObjectUrl, releaseObjectUrl } from '../../services/storageService';
import { exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { formatSeconds } from '../../utils/formatters';

export type SortMode = 'recent' | 'title' | 'progress' | 'added';
export type ViewMode = 'grid' | 'list';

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
}

const TYPE_META: Record<ItemType, { label: string; Icon: typeof BookOpen }> = {
  pdf: { label: 'PDF', Icon: BookOpen },
  md: { label: 'MD', Icon: FileText },
  html: { label: 'HTML', Icon: FileCode2 },
  'book-capture': { label: 'SCAN', Icon: Camera },
  audio: { label: 'AUDIO', Icon: Headphones },
  video: { label: 'VIDEO', Icon: Video },
  yt: { label: 'YT', Icon: Youtube },
};

function ItemCoverThumb({ item }: { item: LibraryItem }) {
  const [url, setUrl] = useState<string | null>(null);
  const { label, Icon } = TYPE_META[item.type];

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

  if (url) {
    return (
      <div className="w-12 h-16 rounded border border-[var(--inkly-border)] overflow-hidden bg-[var(--inkly-surface)] shrink-0 shadow-sm">
        <img src={url} alt="" className="w-full h-full object-cover" />
      </div>
    );
  }

  return (
    <div className="w-12 h-16 rounded border border-[var(--inkly-border)] bg-[var(--inkly-surface)] shrink-0 flex flex-col items-center justify-center gap-1 text-[var(--inkly-muted)]">
      <Icon className="w-4 h-4 text-[var(--inkly-ink)]" />
      <span className="text-[9px] font-mono tracking-wider">{label}</span>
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
}: LibraryShelfProps) {
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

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

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabItems
      .filter((item) => {
        if (selectedTag !== 'all' && !item.tags.includes(selectedTag)) return false;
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
  }, [tabItems, selectedTag, searchQuery, sortMode]);

  const continueSpotlight = useMemo(() => {
    if (searchQuery.trim() || selectedTag !== 'all' || filterTab === 'media') return null;
    const candidates = tabItems
      .filter((i) => !i.missingBinary && i.progress > 0 && i.progress < 0.99)
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    return candidates[0] ?? null;
  }, [tabItems, searchQuery, selectedTag, filterTab]);

  const renderUnitSummary = (item: LibraryItem) => {
    if (item.type === 'audio' || item.type === 'video') {
      const total = item.totalUnits ? ` / ${formatSeconds(item.totalUnits)}` : '';
      return `${formatSeconds(item.lastUnit)}${total}`;
    }
    if (item.type === 'yt') {
      return item.lastUnit > 0 ? `@ ${formatSeconds(item.lastUnit)}` : 'Ready';
    }
    if (item.totalUnits && item.totalUnits > 1) {
      return `p. ${Math.max(1, item.lastUnit)} / ${item.totalUnits}`;
    }
    return `${Math.round(item.progress * 100)}%`;
  };

  const renderItemMenu = (item: LibraryItem) => {
    const isOpen = openMenuId === item.id;
    return (
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => setOpenMenuId(isOpen ? null : item.id)}
          aria-label={`Actions for ${item.title}`}
          className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {isOpen && (
          <div
            role="menu"
            className="absolute right-0 bottom-8 z-30 w-48 rounded-xl border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] shadow-xl py-1.5 text-xs"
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
    <section aria-label="Library shelf" className="space-y-6">
      {/* Search + Sort + Actions Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--inkly-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="library-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, author, or shelf..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[var(--inkly-surface)]/80 border border-[var(--inkly-border)] rounded-lg text-[var(--inkly-ink)] placeholder:text-[var(--inkly-muted)]/75 focus:outline-none focus:border-[var(--inkly-ink)] transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Sort library"
            value={sortMode}
            onChange={(e) => onChangeSort(e.target.value as SortMode)}
            className="inkly-select pl-3 py-2 text-xs"
          >
            <option value="recent">Last Opened</option>
            <option value="title">Title A–Z</option>
            <option value="progress">Progress</option>
            <option value="added">Recently Added</option>
          </select>

          <div className="inkly-pill-group flex items-center overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeView('grid')}
              aria-label="Grid view"
              className={`p-2 ${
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
              className={`p-2 ${
                viewMode === 'list'
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            id="quick-capture-btn"
            type="button"
            onClick={onOpenCapture}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)] transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
            Capture Book
          </button>
          <button
            id="open-add-modal-btn"
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90 transition-opacity"
          >
            + Add Item
          </button>
        </div>
      </div>

      {/* Flat Shelf Tags */}
      {allTags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Shelves">
          <Tag className="w-3.5 h-3.5 text-[var(--inkly-muted)] mr-1" />
          <button
            type="button"
            onClick={() => setSelectedTag('all')}
            className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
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
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                selectedTag === tag
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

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
          className="cursor-pointer border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] hover:border-[var(--inkly-muted)] rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 transition-colors"
        >
          <div className="flex items-center gap-4 min-w-0">
            <ItemCoverThumb item={continueSpotlight} />
            <div className="min-w-0 space-y-1">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--inkly-accent)] whitespace-nowrap">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--inkly-accent)' }}
                />
                Continue Reading
              </span>
              <h2 className="font-serif text-lg font-semibold truncate">
                {continueSpotlight.title}
              </h2>
              <p className="text-xs text-[var(--inkly-muted)] truncate">
                {continueSpotlight.author ? `${continueSpotlight.author} · ` : ''}
                {renderUnitSummary(continueSpotlight)}
              </p>
            </div>
          </div>

          <span className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)]">
            <Play className="w-3.5 h-3.5" />
            Resume
          </span>
        </div>
      )}

      {/* Items Grid or Compact List */}
      {visibleItems.length === 0 ? (
        <div className="border border-dashed border-[var(--inkly-border)] rounded-xl py-16 px-6 text-center space-y-3 bg-[var(--inkly-surface)]/40">
          <p className="font-serif text-lg">Your shelf is quiet.</p>
          <p className="text-sm text-[var(--inkly-muted)] max-w-sm mx-auto">
            Add a PDF, Markdown note, HTML article, physical book capture, audio track, or YouTube lecture.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={onOpenAdd}
              className="px-4 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg"
            >
              + Add to Library
            </button>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <div className="border border-[var(--inkly-border)] rounded-xl divide-y divide-[var(--inkly-border)] bg-[var(--inkly-elevated)]">
          {visibleItems.map((item) => {
            const { label } = TYPE_META[item.type];
            const noteCount = noteCountByItem.get(item.id) || 0;
            return (
              <div
                key={item.id}
                onClick={() => (item.missingBinary ? onRelinkItem(item) : onOpenItem(item))}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--inkly-surface)]/50 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--inkly-border)] bg-[var(--inkly-surface)] shrink-0">
                    {label}
                  </span>
                  <div className="min-w-0">
                    <p className="font-serif text-sm font-semibold truncate">{item.title}</p>
                    <p className="text-[11px] text-[var(--inkly-muted)] truncate">
                      {item.author ? `${item.author} · ` : ''}
                      {renderUnitSummary(item)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {noteCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--inkly-muted)]">
                      <MessageSquare className="w-3 h-3" />
                      {noteCount}
                    </span>
                  )}
                  {renderItemMenu(item)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleItems.map((item) => {
            const { label, Icon } = TYPE_META[item.type];
            const noteCount = noteCountByItem.get(item.id) || 0;
            const pct = Math.min(100, Math.max(0, Math.round(item.progress * 100)));

            return (
              <article
                key={item.id}
                className="group relative flex flex-col justify-between border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] hover:border-[var(--inkly-muted)] rounded-xl p-4 transition-colors duration-150"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => (item.missingBinary ? onRelinkItem(item) : onOpenItem(item))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (item.missingBinary) onRelinkItem(item);
                      else onOpenItem(item);
                    }
                  }}
                  className="cursor-pointer focus:outline-none space-y-3"
                >
                  {/* Top row */}
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono tracking-wider text-[var(--inkly-muted)]">
                    <span className="inline-flex items-center gap-1 uppercase">
                      <Icon className="w-3 h-3" />
                      {label}
                    </span>
                    {noteCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--inkly-ink)] tabular-nums">
                        <MessageSquare className="w-3 h-3 text-[var(--inkly-accent)]" />
                        {noteCount}
                      </span>
                    )}
                  </div>

                  {/* Bookplate Header: Cover Thumb + Title & Author */}
                  <div className="flex items-start gap-3">
                    <ItemCoverThumb item={item} />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-serif text-[16px] leading-snug font-semibold line-clamp-2 group-hover:underline decoration-[var(--inkly-muted)] underline-offset-4">
                        {item.title}
                      </h2>
                      {item.author && (
                        <p className="text-xs text-[var(--inkly-muted)] mt-1 truncate">
                          {item.author}
                        </p>
                      )}
                      {item.missingBinary && (
                        <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-mono text-[var(--inkly-accent)]">
                          <AlertCircle className="w-3 h-3" />
                          Missing file · Tap to relink
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Tags */}
                  {item.tags.length > 0 && (
                    <p className="text-[11px] text-[var(--inkly-muted)] truncate">
                      {item.tags.slice(0, 3).join(' · ')}
                    </p>
                  )}
                </div>

                {/* Bottom progress strip + accessible actions menu */}
                <div className="mt-4 pt-3 border-t border-[var(--inkly-border)] space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[var(--inkly-muted)] tabular-nums">
                    <span className="truncate">{renderUnitSummary(item)}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span>{pct}%</span>
                      {renderItemMenu(item)}
                    </div>
                  </div>
                  <div className="h-[2px] w-full bg-[var(--inkly-border)] rounded-full overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: 'var(--inkly-accent)',
                      }}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
