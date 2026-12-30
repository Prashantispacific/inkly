import { useEffect, useState } from 'react';
import { BookmarkCheck, Check, X } from 'lucide-react';
import {
  db,
  type WishlistFormat,
  type WishlistItem,
  type WishlistPriority,
} from '../../db/schema';
import { useBackHandler } from '../../hooks/useBackHandler';
import { createId } from '../../utils/formatters';

interface WishlistModalProps {
  isOpen: boolean;
  existingItem?: WishlistItem | null;
  existingTags: string[];
  onClose: () => void;
}

const FORMAT_OPTIONS: Array<{ value: WishlistFormat; label: string }> = [
  { value: 'book', label: 'Any Book' },
  { value: 'epub', label: 'EPUB' },
  { value: 'pdf', label: 'PDF' },
  { value: 'html', label: 'HTML / Web' },
  { value: 'md', label: 'Markdown / Notes' },
  { value: 'audio', label: 'Audio' },
  { value: 'video', label: 'Video' },
  { value: 'yt', label: 'YouTube' },
];

const PRIORITY_OPTIONS: Array<{ value: WishlistPriority; label: string }> = [
  { value: 'high', label: 'Up Next' },
  { value: 'medium', label: 'Soon' },
  { value: 'low', label: 'Someday' },
];

export function WishlistModal({
  isOpen,
  existingItem = null,
  existingTags,
  onClose,
}: WishlistModalProps) {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [format, setFormat] = useState<WishlistFormat>('book');
  const [priority, setPriority] = useState<WishlistPriority>('medium');
  const [tagsInput, setTagsInput] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useBackHandler(isOpen, onClose, 250);

  useEffect(() => {
    if (!isOpen) return;
    if (existingItem) {
      setTitle(existingItem.title);
      setAuthor(existingItem.author || '');
      setFormat(existingItem.format || 'book');
      setPriority(existingItem.priority || 'medium');
      setTagsInput(existingItem.tags.join(', '));
      setSourceUrl(existingItem.sourceUrl || '');
      setNotes(existingItem.notes || '');
    } else {
      setTitle('');
      setAuthor('');
      setFormat('book');
      setPriority('medium');
      setTagsInput('');
      setSourceUrl('');
      setNotes('');
    }
  }, [isOpen, existingItem]);

  if (!isOpen) return null;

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
    const curr = parseTags();
    const next = curr.includes(tag) ? curr.filter((t) => t !== tag) : [...curr, tag];
    setTagsInput(next.join(', '));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const now = Date.now();
      const item: WishlistItem = {
        id: existingItem?.id || createId('wish'),
        title: title.trim(),
        author: author.trim() || undefined,
        format,
        priority,
        tags: parseTags(),
        sourceUrl: sourceUrl.trim() || undefined,
        notes: notes.trim() || undefined,
        createdAt: existingItem?.createdAt || now,
        updatedAt: now,
      };
      await db.wishlist.put(item);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const activeTags = parseTags();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[1px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border border-[var(--inkly-border)] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--inkly-border)]">
          <div className="flex items-center gap-2">
            <BookmarkCheck className="w-4 h-4 text-[var(--inkly-accent)]" />
            <h2 className="font-serif text-lg font-semibold">
              {existingItem ? 'Edit Wishlist Entry' : 'Add to Wishlist'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wishlist dialog"
            className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto text-xs">
          <div>
            <label className="block font-medium text-[var(--inkly-muted)] mb-1">
              Title
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Gödel, Escher, Bach"
              className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--inkly-muted)] mb-1">
                Author / Creator
              </label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Optional"
                className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
              />
            </div>

            <div>
              <label className="block font-medium text-[var(--inkly-muted)] mb-1">
                Preferred Format
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as WishlistFormat)}
                className="inkly-select w-full h-9 pl-3 text-xs"
              >
                {FORMAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--inkly-muted)]">Priority</span>
            <div className="grid grid-cols-3 gap-2">
              {PRIORITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPriority(opt.value)}
                  className={`h-9 rounded-lg border font-medium transition-colors ${
                    priority === opt.value
                      ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)] border-[var(--inkly-ink)]'
                      : 'border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block font-medium text-[var(--inkly-muted)]">
              Shelves / Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="e.g. Philosophy, Hindi Lit, Research"
              className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
            {existingTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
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

          <div>
            <label className="block font-medium text-[var(--inkly-muted)] mb-1">
              Source Link (optional)
            </label>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-9 px-3 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
            />
          </div>

          <div>
            <label className="block font-medium text-[var(--inkly-muted)] mb-1">
              Why Read / Notes (optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Recommended by a friend, chapter reference, ISBN..."
              className="w-full px-3 py-2 text-sm bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)] resize-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--inkly-border)]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 text-xs text-[var(--inkly-muted)] hover:text-[var(--inkly-ink)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium bg-[var(--inkly-ink)] text-[var(--inkly-bg)] rounded-lg disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {existingItem ? 'Save Changes' : 'Save to Wishlist'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
