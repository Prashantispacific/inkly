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
  type LibraryItem,
  type Note,
  type NoteKind,
} from '../../db/schema';
import { renderSafeMarkdown } from '../../engines/docEngine';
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
  pendingAnchor: PendingNoteAnchor | null;
  focusedNoteId?: string | null;
  isCanvasMode: boolean;
  onClearPending: () => void;
  onRequestDropPin: () => void;
  onJumpToNote: (note: Note) => void;
  onClose: () => void;
}

export function NoteSheet({
  isOpen,
  item,
  notes,
  currentPage,
  pendingAnchor,
  focusedNoteId,
  isCanvasMode,
  onClearPending,
  onRequestDropPin,
  onJumpToNote,
  onClose,
}: NoteSheetProps) {
  const [content, setContent] = useState('');
  const [filterScope, setFilterScope] = useState<'page' | 'all'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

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
    anchorMeta: { page: currentPage },
    contextLabel:
      item.type === 'md' || item.type === 'html' ? 'Document Note' : `p. ${currentPage}`,
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() && activeAnchor.kind !== 'bookmark') return;

    const now = Date.now();
    await db.notes.put({
      id: createId('note'),
      itemId: item.id,
      kind: activeAnchor.kind,
      anchorType: activeAnchor.anchorType,
      anchorValue: activeAnchor.anchorValue,
      anchorMeta: activeAnchor.anchorMeta,
      contextLabel: activeAnchor.contextLabel,
      content: content.trim() || 'Bookmarked page',
      createdAt: now,
      updatedAt: now,
    });
    setContent('');
    onClearPending();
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

  const sortedNotes = [...notes]
    .filter((n) => {
      if (filterScope === 'all') return true;
      const notePage =
        n.anchorMeta?.page ?? (n.anchorType === 'page' ? Number(n.anchorValue) : undefined);
      return notePage === currentPage;
    })
    .sort((a, b) => b.createdAt - a.createdAt);

  const renderAnchorIcon = (note: Note) => {
    if (note.kind === 'bookmark') return <Bookmark className="w-3 h-3" />;
    if (note.anchorType === 'pin') return <MapPin className="w-3 h-3" />;
    if (note.anchorType === 'text') return <Quote className="w-3 h-3" />;
    return <MessageSquarePlus className="w-3 h-3" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        aria-label="Book notes"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[#F4F1EA] text-[#222222] border-l border-[#DDD7CB] shadow-2xl flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[#DDD7CB]">
          <div className="min-w-0">
            <h2 className="font-serif text-base font-semibold truncate">{item.title}</h2>
            <p className="text-[11px] font-mono text-[#6B6860]">{notes.length} anchored notes</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => exportItemNotesAsMarkdown(item.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#DDD7CB] rounded-lg hover:bg-[#ECE8DF] whitespace-nowrap"
              title="Export Book Notes as .md"
            >
              <Download className="w-3.5 h-3.5" />
              Export .md
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#6B6860] hover:bg-[#ECE8DF]"
              aria-label="Close notes"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Composer */}
        <form onSubmit={handleSave} className="p-4 border-b border-[#DDD7CB] bg-[#ECE8DF]/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-mono text-[#222222] bg-[#ECE8DF] px-2 py-0.5 rounded border border-[#DDD7CB]">
              {activeAnchor.anchorType === 'pin' && <MapPin className="w-3 h-3" />}
              {activeAnchor.anchorType === 'text' && <Quote className="w-3 h-3" />}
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
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border border-[#222222]/30 text-[#222222] hover:bg-[#ECE8DF]"
                >
                  <MapPin className="w-3 h-3" />
                  Tap Page to Pin
                </button>
              )}
              {pendingAnchor && (
                <button
                  type="button"
                  onClick={onClearPending}
                  className="text-[11px] text-[#6B6860] hover:text-[#222222]"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {activeAnchor.anchorMeta?.quote && (
            <blockquote className="text-xs italic text-[#6B6860] border-l-2 border-[#222222]/40 pl-2.5 line-clamp-3">
              “{activeAnchor.anchorMeta.quote}”
            </blockquote>
          )}

          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write a margin note (Markdown supported)..."
            className="w-full px-3 py-2 text-sm bg-[#F4F1EA] border border-[#DDD7CB] rounded-lg focus:outline-none focus:border-[#222222] resize-none"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-3.5 py-1.5 text-xs font-medium bg-[#222222] text-[#F4F1EA] rounded-lg hover:bg-[#333333]"
            >
              Anchor Note
            </button>
          </div>
        </form>

        {/* Scope Filter */}
        {(item.type === 'pdf' || item.type === 'book-capture') && (
          <div className="flex items-center gap-2 px-4 py-2 border-b border-[#DDD7CB] text-xs">
            <button
              type="button"
              onClick={() => setFilterScope('all')}
              className={`px-2.5 py-1 rounded ${
                filterScope === 'all' ? 'bg-[#222222] text-[#F4F1EA]' : 'text-[#6B6860]'
              }`}
            >
              All Book ({notes.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterScope('page')}
              className={`px-2.5 py-1 rounded ${
                filterScope === 'page' ? 'bg-[#222222] text-[#F4F1EA]' : 'text-[#6B6860]'
              }`}
            >
              This Page (p. {currentPage})
            </button>
          </div>
        )}

        {/* Notes List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {sortedNotes.length === 0 ? (
            <p className="text-sm text-[#6B6860] italic py-8 text-center">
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
                      ? 'border-[#222222] bg-[#ECE8DF]'
                      : 'border-[#DDD7CB] bg-[#F4F1EA] hover:bg-[#ECE8DF]/40'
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
                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-[#ECE8DF] border border-[#DDD7CB] text-[#222222] hover:bg-[#DDD7CB]/60"
                      title="Jump to anchored location"
                    >
                      {renderAnchorIcon(note)}
                      {note.contextLabel}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[#6B6860]">
                        {formatRelativeDate(note.createdAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(note.id);
                          setEditDraft(note.content);
                        }}
                        className="p-1 text-[#6B6860] hover:text-[#222222]"
                        title="Edit note"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => db.notes.delete(note.id)}
                        className="p-1 text-[#6B6860] hover:text-red-800"
                        title="Delete note"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {note.anchorMeta?.quote && (
                    <p className="text-xs italic text-[#6B6860] border-l-2 border-[#DDD7CB] pl-2">
                      “{note.anchorMeta.quote}”
                    </p>
                  )}
                  {isEditing ? (
                    <div className="space-y-2 pt-1">
                      <textarea
                        rows={3}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm bg-white/70 border border-[#222222]/40 rounded-lg focus:outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-1 text-xs text-[#6B6860]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(note.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#222222] text-[#F4F1EA] rounded-md"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="inkly-prose text-sm text-[#222222] leading-relaxed [&>p]:mb-1.5 [&>p:last-child]:mb-0"
                      dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(note.content) }}
                    />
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
