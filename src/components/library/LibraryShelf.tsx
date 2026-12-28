import { useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  FileCode2,
  FileText,
  Headphones,
  MessageSquare,
  Play,
  Search,
  Tag,
  Trash2,
  Video,
  Youtube,
} from 'lucide-react';
import type { ItemType, LibraryItem, Note } from '../../db/schema';
import { formatBytes, formatRelativeDate, formatSeconds } from '../../utils/formatters';

interface LibraryShelfProps {
  items: LibraryItem[];
  notes: Note[];
  filterTab: 'all' | 'reading' | 'media';
  onOpenItem: (item: LibraryItem) => void;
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

export function LibraryShelf({
  items,
  notes,
  filterTab,
  onOpenItem,
  onDeleteItem,
  onOpenAdd,
  onOpenCapture,
}: LibraryShelfProps) {
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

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
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  }, [tabItems, selectedTag, searchQuery]);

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

  return (
    <section aria-label="Library shelf" className="space-y-6">
      {/* Search + Flat Tag Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6B6860] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="library-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, author, or shelf..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#ECE8DF]/70 border border-[#DDD7CB] rounded-lg text-[#222222] placeholder:text-[#6B6860]/75 focus:outline-none focus:border-[#222222] transition-colors"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            id="quick-capture-btn"
            type="button"
            onClick={onOpenCapture}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#DDD7CB] rounded-lg text-[#222222] hover:bg-[#ECE8DF] transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
            Capture Book
          </button>
          <button
            id="open-add-modal-btn"
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg hover:bg-[#333333] transition-colors"
          >
            + Add Item
          </button>
        </div>
      </div>

      {/* Flat Shelf Tags */}
      {allTags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Shelves">
          <Tag className="w-3.5 h-3.5 text-[#6B6860] mr-1" />
          <button
            type="button"
            onClick={() => setSelectedTag('all')}
            className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
              selectedTag === 'all'
                ? 'bg-[#222222] text-[#F4F1EA]'
                : 'text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]'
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
                  ? 'bg-[#222222] text-[#F4F1EA]'
                  : 'text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {/* Items Grid */}
      {visibleItems.length === 0 ? (
        <div className="border border-dashed border-[#DDD7CB] rounded-xl py-16 px-6 text-center space-y-3 bg-[#ECE8DF]/30">
          <p className="font-serif text-lg text-[#222222]">Your shelf is quiet.</p>
          <p className="text-sm text-[#6B6860] max-w-sm mx-auto">
            Add a PDF, Markdown note, HTML article, physical book capture, audio track, or YouTube lecture.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={onOpenAdd}
              className="px-4 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg"
            >
              + Add to Library
            </button>
          </div>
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
                className="group relative flex flex-col justify-between border border-[#DDD7CB] bg-[#F4F1EA] hover:bg-[#EFECE3] hover:border-[#BDB6A8] rounded-xl p-4 transition-all duration-150"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenItem(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenItem(item);
                    }
                  }}
                  className="cursor-pointer focus:outline-none space-y-3"
                >
                  {/* Top row: Format badge + scanned pill + note count */}
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#6B6860]">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[#DDD7CB] rounded bg-[#ECE8DF]/80 text-[#222222] font-medium">
                        <Icon className="w-3 h-3" />
                        {label}
                      </span>
                      {item.isScanned && (
                        <span className="px-1.5 py-0.5 border border-[#DDD7CB] rounded text-[10px]">
                          E-INK SCAN
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {noteCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#222222]">
                          <MessageSquare className="w-3 h-3" />
                          {noteCount}
                        </span>
                      )}
                      <span>{formatRelativeDate(item.lastOpenedAt)}</span>
                    </div>
                  </div>

                  {/* Title & Author */}
                  <div>
                    <h2 className="font-serif text-[17px] leading-snug font-semibold text-[#222222] line-clamp-2 group-hover:underline decoration-[#6B6860]/50 underline-offset-4">
                      {item.title}
                    </h2>
                    {item.author && (
                      <p className="text-xs text-[#6B6860] mt-1 truncate">{item.author}</p>
                    )}
                  </div>

                  {/* Tags */}
                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="text-[11px] px-2 py-0.5 rounded bg-[#ECE8DF] text-[#6B6860]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bottom progress strip + subtle delete */}
                <div className="mt-4 pt-3 border-t border-[#DDD7CB]/70 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#6B6860]">
                    <span>
                      {renderUnitSummary(item)}
                      {item.fileSize ? ` · ${formatBytes(item.fileSize)}` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <span>{pct}%</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenItem(item);
                        }}
                        title="Open"
                        className="p-1 rounded hover:bg-[#DDD7CB]/60 text-[#222222]"
                      >
                        <Play className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteItem(item);
                        }}
                        title="Remove from library"
                        className="p-1 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-red-900/10 text-[#6B6860] hover:text-red-800 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="h-[2px] w-full bg-[#DDD7CB] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#222222] transition-all duration-300"
                      style={{ width: `${pct}%` }}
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
