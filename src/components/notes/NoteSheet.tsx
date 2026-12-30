import { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  MapPin,
  MessageSquarePlus,
  Pencil,
  Quote,
  Trash2,
  X,
} from 'lucide-react';
import {
  db,
  type AnchorMeta,
  type AnchorType,
  type HighlightColor,
  type LibraryItem,
  type Note,
  type NoteKind,
} from '../../db/schema';
import { HIGHLIGHT_COLORS, renderNoteMarkdown } from '../../engines/docEngine';
import { useBackHandler } from '../../hooks/useBackHandler';
import { exportItemNotesAsMarkdown } from '../../utils/exportNotes';
import { createId, formatRelativeDate } from '../../utils/formatters';

export interface PendingNoteAnchor {
  kind: NoteKind;
  anchorType: AnchorType;
  anchorValue: string | number;
  anchorMeta?: AnchorMeta;
  contextLabel: string;
}

interface NoteSheetProps {
  isOpen: boolean;
  item: LibraryItem;
  notes: Note[];
  currentPage: number;
  chapterTitle?: string;
  pendingAnchor: PendingNoteAnchor | null;
  focusedNoteId?: string | null;
  isCanvasMode: boolean;
  onClearPending: () => void;
  onRequestDropPin: () => void;
  onJumpToNote: (note: Note) => void;
  onDeleteNote?: (note: Note) => Promise<void> | void;
  onClose: () => void;
}

export function NoteSheet({
  isOpen,
  item,
  notes,
  currentPage,
  chapterTitle,
  pendingAnchor,
  focusedNoteId,
  isCanvasMode,
  onClearPending,
  onRequestDropPin,
  onJumpToNote,
  onDeleteNote,
  onClose,
}: NoteSheetProps) {
  const [content, setContent] = useState('');
  const [filterScope, setFilterScope] = useState<'page' | 'all'>('all');
  const [sortOrder, setSortOrder] = useState<'recent' | 'anchor'>('recent');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  useBackHandler(isOpen, onClose, 220);
  useBackHandler(Boolean(editingId), () => setEditingId(null), 300);

  useEffect(() => {
    if (pendingAnchor) {
      setContent('');
    }
  }, [pendingAnchor]);

  if (!isOpen) return null;

  const activeAnchor: PendingNoteAnchor = pendingAnchor ?? {
    kind: 'note',
    anchorType: 'page',
    anchorValue: currentPage,
    anchorMeta:
      item.type === 'epub'
        ? { page: currentPage, chapterIndex: Math.max(0, currentPage - 1), chapterTitle }
        : { page: currentPage },
    contextLabel:
      item.type === 'md' || item.type === 'html'
        ? 'Document Note'
        : item.type === 'epub'
        ? `Ch. ${currentPage}${chapterTitle ? ` · ${chapterTitle.slice(0, 20)}` : ''}`
        : `p. ${currentPage}`,
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() && activeAnchor.kind !== 'bookmark' && activeAnchor.kind !== 'highlight') return;

    const now = Date.now();
    await db.notes.put({
      id: createId('note'),
      itemId: item.id,
      kind: activeAnchor.kind,
      anchorType: activeAnchor.anchorType,
      anchorValue: activeAnchor.anchorValue,
      anchorMeta: activeAnchor.anchorMeta,
      contextLabel: activeAnchor.contextLabel,
      content:
        content.trim() ||
        (activeAnchor.kind === 'bookmark' ? 'Bookmarked page' : ''),
      createdAt: now,
      updatedAt: now,
    });
    setContent('');
    onClearPending();
  };

  const handleRecolorHighlight = async (note: Note, color: HighlightColor) => {
    await db.notes.update(note.id, {
      anchorMeta: { ...note.anchorMeta, color },
      updatedAt: Date.now(),
    });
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

  const handleDelete = async (note: Note) => {
    if (onDeleteNote) {
      await onDeleteNote(note);
    } else {
      await db.notes.delete(note.id);
    }
  };

  const sortedNotes = [...notes]
    .filter((n) => {
      if (filterScope === 'all') return true;
      const notePage =
        n.anchorMeta?.chapterIndex !== undefined
          ? n.anchorMeta.chapterIndex + 1
          : n.anchorMeta?.page ?? (n.anchorType === 'page' ? Number(n.anchorValue) : undefined);
      return notePage === currentPage;
    })
    .sort((a, b) => {
      if (sortOrder === 'anchor') {
        const pa =
          a.anchorMeta?.chapterIndex !== undefined
            ? a.anchorMeta.chapterIndex + 1
            : a.anchorMeta?.page ?? (a.anchorType === 'page' ? Number(a.anchorValue) : 0);
        const pb =
          b.anchorMeta?.chapterIndex !== undefined
            ? b.anchorMeta.chapterIndex + 1
            : b.anchorMeta?.page ?? (b.anchorType === 'page' ? Number(b.anchorValue) : 0);
        if (pa !== pb) return pa - pb;
        const sa = a.anchorMeta?.scrollPercent ?? 0;
        const sb = b.anchorMeta?.scrollPercent ?? 0;
        if (sa !== sb) return sa - sb;
      }
      return b.createdAt - a.createdAt;
    });

  const renderAnchorIcon = (note: Note) => {
    if (note.kind === 'bookmark') return <Bookmark className="w-3 h-3" />;
    if (note.anchorType === 'pin') return <MapPin className="w-3 h-3" />;
    if (note.anchorType === 'text') return <Quote className="w-3 h-3" />;
    return <MessageSquarePlus className="w-3 h-3" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        aria-label="Book notes"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border-l border-[var(--inkly-border)] shadow-2xl flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[var(--inkly-border)]">
          <div className="min-w-0">
            <h2 className="font-serif text-base font-semibold truncate">{item.title}</h2>
            <p className="text-[11px] font-mono text-[var(--inkly-muted)]">
              {notes.length} anchored {notes.length === 1 ? 'note' : 'notes'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => exportItemNotesAsMarkdown(item.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)] whitespace-nowrap"
              title="Export Book Notes as .md"
            >
              <Download className="w-3.5 h-3.5" />
              Export .md
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
              aria-label="Close notes"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSave}
          className="p-4 border-b border-[var(--inkly-border)] bg-[var(--inkly-surface)]/60 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-mono bg-[var(--inkly-elevated)] px-2 py-0.5 rounded border border-[var(--inkly-border)]">
              {activeAnchor.anchorType === 'pin' && <MapPin className="w-3 h-3 text-[var(--inkly-accent)]" />}
              {activeAnchor.anchorType === 'text' && <Quote className="w-3 h-3 text-[var(--inkly-accent)]" />}
              {activeAnchor.contextLabel}
            </span>

            <div className="flex items-center gap-2">
              {isCanvasMode && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestDropPin();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border border-[var(--inkly-border)] hover:bg-[var(--inkly-elevated)]"
                >
                  <MapPin className="w-3 h-3" />
                  Tap Page to Pin
                </button>
              )}
              {pendingAnchor && (
                <button
                  type="button"
                  onClick={onClearPending}
                  className="text-[11px] text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {activeAnchor.anchorMeta?.quote && (
            <blockquote className="text-xs italic text-[var(--inkly-muted)] border-l-2 border-[var(--inkly-accent)] pl-2.5 line-clamp-3">
              “{activeAnchor.anchorMeta.quote}”
            </blockquote>
          )}

          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write a margin note (Markdown supported)..."
            className="w-full px-3 py-2 text-sm bg-[var(--inkly-bg)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)] resize-none"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-3.5 py-1.5 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg hover:opacity-90"
            >
              Anchor Note
            </button>
          </div>
        </form>

        {/* Scope & Sort Bar */}
        <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-[var(--inkly-border)] text-xs">
          <div className="flex items-center gap-1.5">
            {(item.type === 'pdf' || item.type === 'book-capture' || item.type === 'epub') && (
              <>
                <button
                  type="button"
                  onClick={() => setFilterScope('all')}
                  className={`px-2.5 py-1 rounded ${
                    filterScope === 'all'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                      : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  All ({notes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterScope('page')}
                  className={`px-2.5 py-1 rounded ${
                    filterScope === 'page'
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                      : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  {item.type === 'epub' ? `Ch. ${currentPage}` : `p. ${currentPage}`}
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSortOrder((s) => (s === 'recent' ? 'anchor' : 'recent'))}
            className="text-[11px] font-mono text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
          >
            Sort: {sortOrder === 'recent' ? 'Recent' : 'Page Order'}
          </button>
        </div>

        {/* Notes List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {sortedNotes.length === 0 ? (
            <p className="text-sm text-[var(--inkly-muted)] italic py-8 text-center">
              No notes here yet. Tap “Tap Page to Pin”, long-press a page, or select text to anchor a thought.
            </p>
          ) : (
            sortedNotes.map((note) => {
              const highlighted = focusedNoteId === note.id;
              const isEditing = editingId === note.id;
              return (
                <div
                  key={note.id}
                  className={`border rounded-xl p-3 space-y-1.5 transition-colors ${
                    highlighted
                      ? 'border-[var(--inkly-accent)] bg-[var(--inkly-surface)]'
                      : 'border-[var(--inkly-border)] bg-[var(--inkly-bg)] hover:bg-[var(--inkly-surface)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToNote(note);
                        if (window.innerWidth < 768) {
                          onClose();
                        }
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--inkly-surface)] border border-[var(--inkly-border)] hover:border-[var(--inkly-ink)]"
                      title="Jump to anchored location"
                    >
                      {renderAnchorIcon(note)}
                      {note.contextLabel}
                    </button>
                    <div className="flex items-center gap-1.5">
                      {note.kind === 'highlight' && (
                        <div className="inline-flex items-center gap-1 mr-1">
                          {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((c) => (
                            <button
                              key={c}
                              type="button"
                              aria-label={`Set highlight color ${HIGHLIGHT_COLORS[c].label}`}
                              onClick={() => handleRecolorHighlight(note, c)}
                              style={{ backgroundColor: HIGHLIGHT_COLORS[c].swatch }}
                              className={`w-3 h-3 rounded-full transition-transform ${
                                (note.anchorMeta?.color || 'amber') === c
                                  ? 'ring-2 ring-offset-1 ring-[var(--inkly-ink)] scale-110'
                                  : 'opacity-55 hover:opacity-100'
                              }`}
                            />
                          ))}
                        </div>
                      )}
                      <span className="text-[11px] text-[var(--inkly-muted)]">
                        {formatRelativeDate(note.createdAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(note.id);
                          setEditDraft(note.content);
                        }}
                        className="p-1 text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
                        title="Edit note"
                        aria-label="Edit note"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(note)}
                        className="p-1 text-[var(--inkly-muted)] hover:text-red-700"
                        title="Delete note"
                        aria-label="Delete note"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {note.anchorMeta?.quote && (
                    <p className="text-xs italic text-[var(--inkly-muted)] border-l-2 border-[var(--inkly-border)] pl-2">
                      “{note.anchorMeta.quote}”
                    </p>
                  )}
                  {isEditing ? (
                    <div className="space-y-2 pt-1">
                      <textarea
                        rows={3}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
                      />
                      <div className="flex justify-end gap-1.5">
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-md"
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
                    <p className="text-[11px] font-mono text-[var(--inkly-muted)]">
                      Highlighted passage
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
