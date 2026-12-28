import { useEffect, useState } from 'react';
import { ListTree, Loader2, Search, X } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ItemType } from '../../db/schema';
import type { DocSearchMatch, DocTocEntry } from '../../engines/docEngine';
import { searchTextContent } from '../../engines/docEngine';
import { searchPdfDocument, type PdfSearchMatch, type PdfTocEntry } from '../../engines/pdfEngine';

interface ReaderTocSearchSheetProps {
  isOpen: boolean;
  initialTab: 'toc' | 'search';
  itemType: ItemType;
  pdfDoc: PDFDocumentProxy | null;
  pdfToc: PdfTocEntry[];
  docToc: DocTocEntry[];
  plainSearchText: string;
  onJumpToPage: (page: number) => void;
  onJumpToElementId: (id: string) => void;
  onClose: () => void;
}

export function ReaderTocSearchSheet({
  isOpen,
  initialTab,
  itemType,
  pdfDoc,
  pdfToc,
  docToc,
  plainSearchText,
  onJumpToPage,
  onJumpToElementId,
  onClose,
}: ReaderTocSearchSheetProps) {
  const [tab, setTab] = useState<'toc' | 'search'>(initialTab);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [pdfMatches, setPdfMatches] = useState<PdfSearchMatch[]>([]);
  const [docMatches, setDocMatches] = useState<DocSearchMatch[]>([]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen || tab !== 'search') return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setPdfMatches([]);
      setDocMatches([]);
      setSearching(false);
      return;
    }

    const ac = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        if (itemType === 'pdf' && pdfDoc) {
          const hits = await searchPdfDocument(pdfDoc, trimmed, ac.signal);
          if (!ac.signal.aborted) setPdfMatches(hits);
        } else if (itemType === 'md' || itemType === 'html') {
          const hits = searchTextContent(plainSearchText, trimmed);
          if (!ac.signal.aborted) setDocMatches(hits);
        }
      } finally {
        if (!ac.signal.aborted) setSearching(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [isOpen, tab, query, itemType, pdfDoc, plainSearchText]);

  if (!isOpen) return null;

  const isPdf = itemType === 'pdf';
  const tocList = isPdf ? pdfToc : docToc;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-black/35 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        aria-label="Contents and search"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm h-full bg-[var(--inkly-elevated)] text-[var(--inkly-ink)] border-r border-[var(--inkly-border)] shadow-2xl flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--inkly-border)]">
          <div className="flex items-center gap-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setTab('toc')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                tab === 'toc'
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              Contents
            </button>
            <button
              type="button"
              onClick={() => setTab('search')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                tab === 'search'
                  ? 'bg-[var(--inkly-ink)] text-[var(--inkly-bg)]'
                  : 'text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Search
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contents"
            className="p-1.5 rounded-lg text-[var(--inkly-muted)] hover:bg-[var(--inkly-surface)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'toc' ? (
          <div className="flex-1 overflow-y-auto p-3 space-y-1">
            {tocList.length === 0 ? (
              <p className="text-xs text-[var(--inkly-muted)] py-10 text-center px-4">
                No outline headings found in this document.
              </p>
            ) : isPdf ? (
              (tocList as PdfTocEntry[]).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    onJumpToPage(entry.page);
                    onClose();
                  }}
                  style={{ paddingLeft: `${0.75 + (entry.level - 1) * 0.9}rem` }}
                  className="w-full flex items-center justify-between gap-2 py-2 pr-3 rounded-lg text-left text-xs hover:bg-[var(--inkly-surface)] transition-colors"
                >
                  <span className="truncate">{entry.title}</span>
                  <span className="font-mono text-[11px] text-[var(--inkly-muted)] shrink-0">
                    p. {entry.page}
                  </span>
                </button>
              ))
            ) : (
              (tocList as DocTocEntry[]).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    onJumpToElementId(entry.id);
                    onClose();
                  }}
                  style={{ paddingLeft: `${0.75 + (entry.level - 1) * 0.9}rem` }}
                  className="w-full py-2 pr-3 rounded-lg text-left text-xs hover:bg-[var(--inkly-surface)] transition-colors truncate"
                >
                  {entry.title}
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-3 border-b border-[var(--inkly-border)]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--inkly-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search words in this book..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-[var(--inkly-surface)] border border-[var(--inkly-border)] rounded-lg focus:outline-none focus:border-[var(--inkly-ink)]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {itemType === 'book-capture' ? (
                <p className="text-xs text-[var(--inkly-muted)] text-center py-8">
                  Book captures are image-based. Use anchored notes or page numbers to jump.
                </p>
              ) : query.trim().length < 2 ? (
                <p className="text-xs text-[var(--inkly-muted)] text-center py-8">
                  Type at least 2 characters to search.
                </p>
              ) : searching ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--inkly-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Searching pages...
                </div>
              ) : isPdf ? (
                pdfMatches.length === 0 ? (
                  <p className="text-xs text-[var(--inkly-muted)] text-center py-8">
                    No matching text found.
                  </p>
                ) : (
                  pdfMatches.map((m) => (
                    <button
                      key={`${m.page}-${m.matchIndex}`}
                      type="button"
                      onClick={() => {
                        onJumpToPage(m.page);
                        onClose();
                      }}
                      className="w-full text-left p-2.5 rounded-lg border border-[var(--inkly-border)] hover:bg-[var(--inkly-surface)] space-y-1"
                    >
                      <span className="inline-block text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--inkly-surface)] border border-[var(--inkly-border)]">
                        p. {m.page}
                      </span>
                      <p className="text-xs leading-relaxed text-[var(--inkly-ink)]">{m.snippet}</p>
                    </button>
                  ))
                )
              ) : docMatches.length === 0 ? (
                <p className="text-xs text-[var(--inkly-muted)] text-center py-8">
                  No matching text found.
                </p>
              ) : (
                docMatches.map((m) => (
                  <div
                    key={m.index}
                    className="p-2.5 rounded-lg border border-[var(--inkly-border)] bg-[var(--inkly-surface)]/50 text-xs leading-relaxed"
                  >
                    {m.snippet}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
