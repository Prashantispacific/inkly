import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkCheck,
  FilePlus2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  db,
  type WishlistFormat,
  type WishlistItem,
  type WishlistPriority,
} from '../../db/schema';
import { useBackHandler } from '../../hooks/useBackHandler';
import { formatRelativeDate } from '../../utils/formatters';

interface WishlistViewProps {
  items: WishlistItem[];
  onOpenAddModal: () => void;
  onEditItem: (item: WishlistItem) => void;
  onAcquireToLibrary: (item: WishlistItem) => void;
}

const PRIORITY_META: Record<WishlistPriority, { label: string; rank: number }> = {
  high: { label: 'Up Next', rank: 0 },
  medium: { label: 'Soon', rank: 1 },
  low: { label: 'Someday', rank: 2 },
};

const FORMAT_LABELS: Record<WishlistFormat, string> = {
  book: 'BOOK',
  article: 'ARTICLE',
  pdf: 'PDF',
  epub: 'EPUB',
  html: 'HTML',
  md: 'MD',
  'book-capture': 'SCAN',
  audio: 'AUDIO',
  video: 'VIDEO',
  yt: 'YT',
};

export function WishlistView({
  items,
  onOpenAddModal,
  onEditItem,
  onAcquireToLibrary,
}: WishlistViewProps) {
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | WishlistPriority>('all');
  const [sortBy, setSortBy] = useState<'priority' | 'recent' | 'title'>('priority');

  useBackHandler(
    selectedTag !== 'all' || priorityFilter !== 'all' || query.trim() !== '',
    () => {
      setSelectedTag('all');
      setPriorityFilter('all');
      setQuery('');
    },
    60
  );

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      for (const t of it.tags) {
        map.set(t, (map.get(t) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((it) => {
        if (selectedTag !== 'all' && !it.tags.includes(selectedTag)) return false;
        if (priorityFilter !== 'all' && it.priority !== priorityFilter) return false;
        if (!q) return true;
        return (
          it.title.toLowerCase().includes(q) ||
          (it.author && it.author.toLowerCase().includes(q)) ||
          (it.notes && it.notes.toLowerCase().includes(q)) ||
          it.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'recent') return b.updatedAt - a.updatedAt;
        const pa = PRIORITY_META[a.priority]?.rank ?? 1;
        const pb = PRIORITY_META[b.priority]?.rank ?? 1;
        if (pa !== pb) return pa - pb;
        return b.createdAt - a.createdAt;
      });
  }, [items, selectedTag, priorityFilter, query, sortBy]);

  return (
    <section aria-label="Reading wishlist" className="space-y-5">
      {/* Unified h-9 Controls Row */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--inkly-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search wishlist titles, authors, shelves..."
            className="w-full h-9 pl-9 pr-3 text-sm bg-[var(--inkly-surface)]/80 border border-[var(--inkly-border)] rounded-lg text-[var(--inkly-ink)] placeholder:text-[var(--inkly-muted)]/75 focus:outline-none focus:border-[var(--inkly-ink)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter wishlist priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | WishlistPriority)}
            className="inkly-select h-9 pl-3 text-xs"
          >
            <option value="all">All Priorities</option>
            <option value="high">Up Next</option>
            <option value="medium">Soon</option>
            <option value="low">Someday</option>
          </select>

          <select
            aria-label="Sort wishlist"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'priority' | 'recent' | 'title')}
            className="inkly-select h-9 pl-3 text-xs"
          >
            <option value="priority">Priority</option>
            <option value="recent">Recently Updated</option>
            <option value="title">Title A–Z</option>
          </select>

          <button
            id="open-wishlist-add-btn"
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add to Wishlist
          </button>
        </div>
      </div>

      {/* Wishlist Shelves / Tags Strip */}
      {tagCounts.length > 0 && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Wishlist shelves"
        >
          <Tag className="w-3.5 h-3.5 text-[var(--inkly-muted)] shrink-0 mr-1" />
          <button
            type="button"
            onClick={() => setSelectedTag('all')}
            className={`h-7 px-2.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
              selectedTag === 'all'
                ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
            }`}
          >
            All Shelves ({items.length})
          </button>
          {tagCounts.map(([tag, count]) => (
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
              {tag} <span className="opacity-65">({count})</span>
            </button>
          ))}
        </div>
      )}

      {visibleItems.length === 0 ? (
        <div className="border border-dashed border-[var(--inkly-border)] rounded-2xl py-16 px-6 text-center space-y-3 bg-[var(--inkly-surface)]/40">
          <BookmarkCheck className="w-7 h-7 mx-auto text-[var(--inkly-muted)]" />
          <p className="font-serif text-lg">
            {items.length === 0 ? 'Your reading wishlist is empty.' : 'No matching wishlist items.'}
          </p>
          <p className="text-sm text-[var(--inkly-muted)] max-w-md mx-auto">
            Save books, papers, EPUBs, or lectures you want to read next, organize them into shelves, and move them into your Library when acquired.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenAddModal}
              className="h-9 px-4 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg"
            >
              + Add to Wishlist
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleItems.map((item) => {
            const pMeta = PRIORITY_META[item.priority] ?? PRIORITY_META.medium;
            const fmtLabel = FORMAT_LABELS[item.format || 'book'] || 'BOOK';

            return (
              <article
                key={item.id}
                className="flex flex-col justify-between border border-[var(--inkly-border)] bg-[var(--inkly-elevated)] rounded-xl p-4 space-y-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span
                      className={`px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                        item.priority === 'high'
                          ? 'border-[var(--inkly-accent)] text-[var(--inkly-accent)] bg-[var(--inkly-surface)] font-semibold'
                          : 'border-[var(--inkly-border)] text-[var(--inkly-muted)] bg-[var(--inkly-surface)]/70'
                      }`}
                    >
                      {pMeta.label}
                    </span>
                    <span className="text-[var(--inkly-muted)] tracking-wider">{fmtLabel}</span>
                  </div>

                  <div>
                    <h3 className="font-serif text-base font-semibold leading-snug line-clamp-2">
                      {item.title}
                    </h3>
                    {item.author && (
                      <p className="text-xs text-[var(--inkly-muted)] mt-0.5 truncate">
                        {item.author}
                      </p>
                    )}
                  </div>

                  {item.notes && (
                    <p className="text-xs text-[var(--inkly-muted)] leading-relaxed line-clamp-3 border-l-2 border-[var(--inkly-border)] pl-2.5">
                      {item.notes}
                    </p>
                  )}

                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--inkly-surface)] text-[var(--inkly-muted)] border border-[var(--inkly-border)]/70"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--inkly-border)] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onAcquireToLibrary(item)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg bg-[var(--inkly-ink)] text-[var(--inkly-bg)] hover:opacity-90"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    Add to Library
                  </button>

                  <div className="flex items-center gap-1">
                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open source link"
                        aria-label="Open source link"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditItem(item)}
                      title="Edit wishlist item"
                      aria-label={`Edit ${item.title}`}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => db.wishlist.delete(item.id)}
                      title="Remove from wishlist"
                      aria-label={`Remove ${item.title}`}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--inkly-muted)] hover:bg-red-900/10 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-[10px] font-mono text-[var(--inkly-muted)]/75 text-right">
                  Added {formatRelativeDate(item.createdAt)}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
