import { db, type LibraryItem, type Note } from '../db/schema';
import { formatSeconds, slugifyFilename } from './formatters';

function sortNotesForItem(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => {
    const numA = typeof a.anchorValue === 'number' ? a.anchorValue : a.anchorMeta?.page ?? a.anchorMeta?.startTime ?? 0;
    const numB = typeof b.anchorValue === 'number' ? b.anchorValue : b.anchorMeta?.page ?? b.anchorMeta?.startTime ?? 0;
    if (numA !== numB) return numA - numB;
    return a.createdAt - b.createdAt;
  });
}

export function buildItemNotesMarkdown(item: LibraryItem, notes: Note[]): string {
  const sorted = sortNotesForItem(notes);
  const lines: string[] = [
    `# ${item.title}`,
    '',
    `- **Format:** \`${item.type}\``,
    item.author ? `- **Author:** ${item.author}` : '',
    item.tags.length > 0 ? `- **Shelves:** ${item.tags.map((t) => `#${t}`).join(' ')}` : '',
    `- **Progress:** ${Math.round(item.progress * 100)}%`,
    `- **Exported:** ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ].filter(Boolean);

  if (sorted.length === 0) {
    lines.push('_No notes recorded yet._');
    return lines.join('\n');
  }

  for (const note of sorted) {
    let anchorHeading = note.contextLabel;
    if (!anchorHeading) {
      if (note.anchorType === 'timestamp') {
        anchorHeading = formatSeconds(Number(note.anchorValue) || 0);
      } else if (note.anchorType === 'page') {
        anchorHeading = `Page ${note.anchorValue}`;
      } else if (note.anchorType === 'pin') {
        anchorHeading = `Pin (${note.anchorValue})`;
      } else {
        anchorHeading = 'Highlight';
      }
    }

    const kindBadge =
      note.kind === 'bookmark' ? 'Bookmark' : note.kind === 'highlight' ? 'Highlight' : 'Note';
    lines.push(`### ${kindBadge} · ${anchorHeading}`);
    if (note.anchorMeta?.quote) {
      lines.push(`> ${note.anchorMeta.quote.replace(/\n/g, '\n> ')}`);
      lines.push('');
    }
    if (note.content.trim()) {
      lines.push(note.content.trim());
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportItemNotesAsMarkdown(itemId: string): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) return;
  const notes = await db.notes.where('itemId').equals(itemId).toArray();
  const md = buildItemNotesMarkdown(item, notes);
  downloadTextFile(`${slugifyFilename(item.title)}-notes.md`, md);
}

export async function exportAllNotesAsMarkdown(): Promise<void> {
  const items = await db.items.toArray();
  const allNotes = await db.notes.toArray();
  const byItem = new Map<string, Note[]>();
  for (const note of allNotes) {
    const arr = byItem.get(note.itemId) || [];
    arr.push(note);
    byItem.set(note.itemId, arr);
  }

  const sections: string[] = [
    '# Inkly — Exported Notebook',
    '',
    `Exported on ${new Date().toLocaleString()} · ${allNotes.length} notes across ${items.length} items.`,
    '',
  ];

  for (const item of items) {
    const notes = byItem.get(item.id);
    if (!notes || notes.length === 0) continue;
    sections.push(buildItemNotesMarkdown(item, notes));
    sections.push('\n---\n');
  }

  downloadTextFile(`inkly-all-notes-${new Date().toISOString().slice(0, 10)}.md`, sections.join('\n'));
}

export async function exportLibraryMetadataBackup(): Promise<void> {
  const [items, notes, readerStates, capturedPages] = await Promise.all([
    db.items.toArray(),
    db.notes.toArray(),
    db.readerStates.toArray(),
    db.capturedPages.toArray(),
  ]);
  const payload = {
    version: 1,
    exportedAt: Date.now(),
    items,
    notes,
    readerStates,
    capturedPages,
  };
  downloadTextFile(
    `inkly-backup-${new Date().toISOString().slice(0, 10)}.inkly.json`,
    JSON.stringify(payload, null, 2),
    'application/json'
  );
}
