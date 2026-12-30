import { useEffect, useState } from 'react';
import { Camera, Check, FileUp, X } from 'lucide-react';
import { db, type LibraryItem } from '../../db/schema';
import { useBackHandler } from '../../hooks/useBackHandler';

interface ItemEditModalProps {
  item: LibraryItem | null;
  existingTags: string[];
  onClose: () => void;
  onManageCapturePages?: (item: LibraryItem) => void;
  onRelinkFile?: (item: LibraryItem) => void;
}

export function ItemEditModal({
  item,
  existingTags,
  onClose,
  onManageCapturePages,
  onRelinkFile,
}: ItemEditModalProps) {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  useBackHandler(Boolean(item), onClose, 250);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setAuthor(item.author || '');
    setTagsInput(item.tags.join(', '));
  }, [item]);

  if (!item) return null;

  const parseTags = () =>
    Array.from(
      new Set(
        tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

  const toggleSuggestedTag = (tag: string) => {
    const current = parseTags();
    const next = current.includes(tag)
      ? current.filter((t) => t !== tag)
      : [...current, tag];
    setTagsInput(next.join(', '));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await db.items.update(item.id, {
        title: title.trim(),
        author: author.trim() || undefined,
        tags: parseTags(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const activeTags = parseTags();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--inkly-border)]">
          <h2 className="font-serif text-lg font-semibold">Edit Library Entry</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit dialog"
            className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
              Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--inkly-muted)] mb-1">
              Author / Source
            </label>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Optional"
              className="w-full px-3 py-2 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[var(--inkly-muted)]">
              Shelves / Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
            {existingTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {existingTags.map((tag) => {
                  const selected = activeTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleSuggestedTag(tag)}
                      className={`text-[11px] px-2 py-0.5 rounded border transition-colors ${
                        selected
                          ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                          : 'bg-[var(--inkly-surface)] text-[var(--inkly-muted)] border-[var(--inkly-border)] hover:text-[var(--inkly-ink)]'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {(item.type === 'book-capture' || item.missingBinary) && (
            <div className="flex flex-wrap gap-2 pt-1">
              {item.type === 'book-capture' && onManageCapturePages && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onManageCapturePages(item);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[var(--inkly-border)] rounded-lg hover:bg-[var(--inkly-surface)]"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Manage Captured Pages
                </button>
              )}
              {item.missingBinary && onRelinkFile && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRelinkFile(item);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[var(--inkly-accent)] text-[var(--inkly-accent)] rounded-lg hover:bg-[var(--inkly-surface)]"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Relink Missing File
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--inkly-border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              Save Details
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
