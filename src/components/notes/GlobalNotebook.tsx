import { useMemo, useState } from 'react';
import { ArrowUpRight, Bookmark, Clock, Download, MapPin, MessageSquare, Quote, Search, Trash2 } from 'lucide-react';
import { db, type LibraryItem, type Note } from '../../db/schema';
import { renderSafeMarkdown } from '../../engines/docEngine';
import { exportAllNotesAsMarkdown, exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { formatRelativeDate } from '../../utils/formatters';

interface GlobalNotebookProps {
  items: LibraryItem[];
  notes: Note[];
  onJumpToNote: (item: LibraryItem, note: Note) => void;
}

export function GlobalNotebook({ items, notes, onJumpToNote }: GlobalNotebookProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'page' | 'pin' | 'text' | 'timestamp'>('all');

  const itemMap = useMemo(() => {
    const map = new Map<string, LibraryItem>();
    for (const it of items) map.set(it.id, it);
    return map;
  }, [items]);

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...notes]
      .filter((n) => {
        if (typeFilter !== 'all' && n.anchorType !== typeFilter) return false;
        if (!q) return true;
        const parent = itemMap.get(n.itemId);
        return (
          n.content.toLowerCase().includes(q) ||
          n.contextLabel.toLowerCase().includes(q) ||
          (n.anchorMeta?.quote && n.anchorMeta.quote.toLowerCase().includes(q)) ||
          (parent && parent.title.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [notes, typeFilter, query, itemMap]);

  const renderAnchorBadge = (note: Note) => {
    if (note.kind === 'bookmark') return <Bookmark className="w-3 h-3" />;
    if (note.anchorType === 'pin') return <MapPin className="w-3 h-3" />;
    if (note.anchorType === 'text') return <Quote className="w-3 h-3" />;
    if (note.anchorType === 'timestamp') return <Clock className="w-3 h-3" />;
    return <MessageSquare className="w-3 h-3" />;
  };

  return (
    <section aria-label="Global notebook" className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6B6860] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, quotes, or book titles..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#ECE8DF]/70 border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222]"
          />
        </div>

        <button
          type="button"
          onClick={exportAllNotesAsMarkdown}
          disabled={notes.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg hover:bg-[#333333] disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" />
          Export All Notes (.md)
        </button>
      </div>

      {/* Anchor Type Filter */}
      <div className="flex items-center gap-1.5 flex-wrap text-xs">
        {(
          [
            ['all', 'All Anchors'],
            ['page', 'Pages'],
            ['pin', 'Spatial Pins'],
            ['text', 'Highlights'],
            ['timestamp', 'Media Timestamps'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setTypeFilter(val)}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              typeFilter === val
                ? 'bg-[#222222] text-[#F4F1EA]'
                : 'text-[#6B6860] hover:bg-[#ECE8DF] hover:text-[#222222]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filteredNotes.length === 0 ? (
        <div className="border border-dashed border-[#DDD7CB] rounded-xl py-16 px-6 text-center space-y-2 bg-[#ECE8DF]/30">
          <p className="font-serif text-lg text-[#222222]">No matching notes</p>
          <p className="text-sm text-[#6B6860]">
            Anchor notes to pages, spatial pins, highlighted snippets, or -15s media timestamps as you read.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotes.map((note) => {
            const parent = itemMap.get(note.itemId);
            return (
              <article
                key={note.id}
                className="border border-[#DDD7CB] rounded-xl p-4 bg-[#F4F1EA] hover:bg-[#EFECE3] transition-colors space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {parent ? (
                      <button
                        type="button"
                        onClick={() => onJumpToNote(parent, note)}
                        className="inline-flex items-center gap-1 font-serif text-sm font-semibold text-[#222222] hover:underline truncate"
                      >
                        {parent.title}
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ) : (
                      <span className="text-xs text-[#6B6860]">Removed item</span>
                    )}
                    <button
                      type="button"
                      disabled={!parent}
                      onClick={() => parent && onJumpToNote(parent, note)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-[#ECE8DF] border border-[#DDD7CB] text-[#222222] hover:bg-[#DDD7CB]/60"
                    >
                      {renderAnchorBadge(note)}
                      {note.contextLabel}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] text-[#6B6860]">
                    <span>{formatRelativeDate(note.createdAt)}</span>
                    {parent && (
                      <button
                        type="button"
                        onClick={() => exportItemNotesAsMarkdown(parent.id)}
                        title="Export this item's notes as .md"
                        className="p-1 rounded hover:bg-[#ECE8DF] hover:text-[#222222]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => db.notes.delete(note.id)}
                      title="Delete note"
                      className="p-1 rounded hover:bg-red-900/10 hover:text-red-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {note.anchorMeta?.quote && (
                  <blockquote className="text-xs italic text-[#6B6860] border-l-2 border-[#DDD7CB] pl-3">
                    “{note.anchorMeta.quote}”
                  </blockquote>
                )}

                <div
                  className="inkly-prose text-sm text-[#222222] leading-relaxed [&>p]:mb-1.5 [&>p:last-child]:mb-0"
                  dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(note.content) }}
                />
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
