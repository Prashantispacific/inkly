import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Clock,
  Download,
  MapPin,
  MessageSquare,
  Pencil,
  Quote,
  Search,
  Trash2,
} from 'lucide-react';
import { db, type LibraryItem, type Note } from '../../db/schema';
import { renderNoteMarkdown } from '../../engines/docEngine';
import { HIGHLIGHT_COLORS } from '../../engines/docEngine';
import { useBackHandler } from '../../hooks/useBackHandler';
import { exportAllNotesAsMarkdown, exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { formatRelativeDate } from '../../utils/formatters';

interface GlobalNotebookProps {
  items: LibraryItem[];
  notes: Note[];
  onJumpToNote: (item: LibraryItem, note: Note) => void;
  onDeleteNote?: (note: Note) => Promise<void> | void;
}

export function GlobalNotebook({
  items,
  notes,
  onJumpToNote,
  onDeleteNote,
}: GlobalNotebookProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'page' | 'pin' | 'text' | 'timestamp'>('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'note' | 'highlight' | 'bookmark'>('all');
  const [itemFilter, setItemFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  useBackHandler(Boolean(editingId), () => setEditingId(null), 300);

  const itemMap = useMemo(() => {
    const map = new Map<string, LibraryItem>();
    for (const it of items) map.set(it.id, it);
    return map;
  }, [items]);

  const itemsWithNotes = useMemo(() => {
    const ids = new Set(notes.map((n) => n.itemId));
    return items.filter((i) => ids.has(i.id)).sort((a, b) => a.title.localeCompare(b.title));
  }, [items, notes]);

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...notes]
      .filter((n) => {
        if (typeFilter !== 'all' && n.anchorType !== typeFilter) return false;
        if (kindFilter !== 'all' && n.kind !== kindFilter) return false;
        if (itemFilter !== 'all' && n.itemId !== itemFilter) return false;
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
  }, [notes, typeFilter, kindFilter, itemFilter, query, itemMap]);

  const renderAnchorBadge = (note: Note) => {
    if (note.kind === 'bookmark') return <Bookmark className="w-3 h-3 text-[var(--inkly-accent)]" />;
    if (note.anchorType === 'pin') return <MapPin className="w-3 h-3 text-[var(--inkly-accent)]" />;
    if (note.anchorType === 'text') return <Quote className="w-3 h-3 text-[var(--inkly-accent)]" />;
    if (note.anchorType === 'timestamp') return <Clock className="w-3 h-3 text-[var(--inkly-accent)]" />;
    return <MessageSquare className="w-3 h-3" />;
  };

  const handleSaveEdit = async (noteId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    await db.notes.update(noteId, {
      content: trimmed,
      updatedAt: Date.now(),
    });
    setEditingId(null);
    setEditDraft('');
  };

  return (
    <section aria-label="Global notebook" className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--inkly-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, quotes, or book titles..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[var(--inkly-surface)]/80 border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by book"
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
            className="inkly-select max-w-[210px] pl-3 py-2 text-xs"
          >
            <option value="all">All Books & Media</option>
            {itemsWithNotes.map((it) => (
              <option key={it.id} value={it.id}>
                {it.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={exportAllNotesAsMarkdown}
            disabled={notes.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export All Notes (.md)
          </button>
        </div>
      </div>

      {/* Anchor Type + Kind Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              ['all', 'All Anchors'],
              ['page', 'Pages'],
              ['pin', 'Spatial Pins'],
              ['text', 'Highlights'],
              ['timestamp', 'Timestamps'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTypeFilter(val)}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                typeFilter === val
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              ['all', 'All Kinds'],
              ['note', 'Notes'],
              ['highlight', 'Highlights'],
              ['bookmark', 'Bookmarks'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setKindFilter(val)}
              className={`px-2.5 py-1 rounded-md border transition-colors ${
                kindFilter === val
                  ? 'border-[var(--inkly-ink)] bg-[var(--inkly-surface)] text-[var(--inkly-ink)] font-medium'
                  : 'border-transparent text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredNotes.length === 0 ? (
        <div className="border border-dashed border-[var(--inkly-border)] rounded-xl py-16 px-6 text-center space-y-2 bg-[var(--inkly-surface)]/40">
          <p className="font-serif text-lg">No matching notes</p>
          <p className="text-sm text-[var(--inkly-muted)]">
            Anchor notes to pages, spatial pins, highlighted snippets, or -15s media timestamps as you read.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotes.map((note) => {
            const parent = itemMap.get(note.itemId);
            const isEditing = editingId === note.id;
            return (
              <article
                key={note.id}
                className="border border-[var(--inkly-border)] rounded-xl p-4 bg-[var(--inkly-elevated)] hover:border-[var(--inkly-muted)] transition-colors space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {parent ? (
                      <button
                        type="button"
                        onClick={() => onJumpToNote(parent, note)}
                        className="inline-flex items-center gap-1 font-serif text-sm font-semibold hover:underline truncate"
                      >
                        {parent.title}
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    ) : (
                      <span className="text-xs text-[var(--inkly-muted)]">Removed item</span>
                    )}
                    <button
                      type="button"
                      disabled={!parent}
                      onClick={() => parent && onJumpToNote(parent, note)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--inkly-surface)] border border-[var(--inkly-border)] hover:border-[var(--inkly-ink)]"
                    >
                      {renderAnchorBadge(note)}
                      {note.contextLabel}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--inkly-muted)]">
                    <span>{formatRelativeDate(note.createdAt)}</span>
                    {parent && (
                      <button
                        type="button"
                        onClick={() => exportItemNotesAsMarkdown(parent.id)}
                        title="Export this item's notes as .md"
                        className="p-1 rounded hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(note.id);
                        setEditDraft(note.content);
                      }}
                      title="Edit note"
                      aria-label="Edit note"
                      className="p-1 rounded hover:bg-[var(--inkly-surface)] hover:text-[var(--inkly-ink)]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onDeleteNote ? onDeleteNote(note) : db.notes.delete(note.id)
                      }
                      title="Delete note"
                      aria-label="Delete note"
                      className="p-1 rounded hover:bg-red-900/10 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {note.anchorMeta?.quote && (
                  <blockquote className="text-xs italic text-[var(--inkly-muted)] border-l-2 border-[var(--inkly-accent)] pl-3">
                    “{note.anchorMeta.quote}”
                  </blockquote>
                )}

                {isEditing ? (
                  <div className="space-y-2 pt-1">
                    <textarea
                      rows={3}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[var(--inkly-bg)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 text-xs text-[var(--inkly-muted)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(note.id)}
                        className="inline-flex items-center gap-1 px-3 py-1 text-xs bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-md"
                      >
                        <Check className="w-3 h-3" /> Save
                      </button>
                    </div>
                  </div>
                ) : note.content ? (
                  <div
                    className="inkly-prose text-sm leading-relaxed [&>p]:mb-1.5 [&>p:last-child]:mb-0"
                    dangerouslySetInnerHTML={{ __html: renderNoteMarkdown(note.content) }}
                  />
                ) : (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--inkly-muted)]">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{
                        backgroundColor:
                          HIGHLIGHT_COLORS[note.anchorMeta?.color || 'amber'].swatch,
                      }}
                    />
                    Highlighted passage
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
