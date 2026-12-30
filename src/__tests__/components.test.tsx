import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, DEFAULT_READER_STATE, type LibraryItem, type Note, type WishlistItem } from '../db/schema';
import { LibraryShelf } from '../components/library/LibraryShelf';
import { WishlistView } from '../components/library/WishlistView';
import { GlobalNotebook } from '../components/notes/GlobalNotebook';
import { NoteSheet } from '../components/notes/NoteSheet';
import { ReaderSettingsSheet } from '../components/reader/ReaderSettingsSheet';

const SAMPLE_ITEMS: LibraryItem[] = [
  {
    id: 'item_a',
    title: 'Alpha Monograph',
    author: 'Author A',
    type: 'pdf',
    fileUriOrUrl: 'blob:a',
    tags: ['Philosophy'],
    totalUnits: 120,
    progress: 0.5,
    lastUnit: 60,
    createdAt: 100,
    lastOpenedAt: 500,
  },
  {
    id: 'item_b',
    title: 'Zeta Lecture',
    author: 'Speaker B',
    type: 'yt',
    fileUriOrUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    tags: ['Lectures'],
    progress: 0.1,
    lastUnit: 30,
    createdAt: 200,
    lastOpenedAt: 200,
  },
];

const SAMPLE_NOTES: Note[] = [
  {
    id: 'n1',
    itemId: 'item_a',
    kind: 'note',
    anchorType: 'page',
    anchorValue: 60,
    anchorMeta: { page: 60 },
    contextLabel: 'p. 60',
    content: 'Key thesis on perception.',
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'n2',
    itemId: 'item_b',
    kind: 'note',
    anchorType: 'timestamp',
    anchorValue: 30,
    anchorMeta: { startTime: 30 },
    contextLabel: '00:30',
    content: 'Important quote at 30s.',
    createdAt: 2000,
    updatedAt: 2000,
  },
];

describe('UI Component Flows', () => {
  beforeEach(async () => {
    await db.notes.clear();
    await db.notes.bulkPut(SAMPLE_NOTES);
  });

  it('renders LibraryShelf with touch-accessible menu, Continue Reading spotlight, and filters', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <LibraryShelf
        items={SAMPLE_ITEMS}
        notes={SAMPLE_NOTES}
        filterTab="all"
        sortMode="recent"
        viewMode="grid"
        onChangeSort={vi.fn()}
        onChangeView={vi.fn()}
        onOpenItem={onOpen}
        onEditItem={onEdit}
        onManageCapturePages={vi.fn()}
        onRelinkItem={vi.fn()}
        onDeleteItem={onDelete}
        onOpenAdd={vi.fn()}
        onOpenCapture={vi.fn()}
      />
    );

    expect(screen.getByText(/Continue Reading/i)).toBeInTheDocument();

    // Touch-accessible menu works without hover
    const menuBtn = screen.getByRole('button', { name: /Actions for Alpha Monograph/i });
    await user.click(menuBtn);
    await user.click(screen.getByRole('button', { name: /Edit Details & Shelves/i }));
    expect(onEdit).toHaveBeenCalledWith(SAMPLE_ITEMS[0]);

    // Tag filter narrows items
    await user.click(screen.getByRole('button', { name: 'Lectures' }));
    expect(screen.queryByText('Alpha Monograph')).not.toBeInTheDocument();
    expect(screen.getByText('Zeta Lecture')).toBeInTheDocument();
  });

  it('supports adding, editing, and deleting notes inside NoteSheet', async () => {
    const user = userEvent.setup();
    const onDeleteNote = vi.fn();

    render(
      <NoteSheet
        isOpen={true}
        item={SAMPLE_ITEMS[0]}
        notes={[SAMPLE_NOTES[0]]}
        currentPage={60}
        pendingAnchor={null}
        isCanvasMode={true}
        onClearPending={vi.fn()}
        onRequestDropPin={vi.fn()}
        onJumpToNote={vi.fn()}
        onDeleteNote={onDeleteNote}
        onClose={vi.fn()}
      />
    );

    await user.type(screen.getByPlaceholderText(/Write a margin note/i), 'New margin insight');
    await user.click(screen.getByRole('button', { name: 'Anchor Note' }));
    expect(await db.notes.count()).toBe(3);

    await user.click(screen.getByRole('button', { name: 'Edit note' }));
    const editBox = screen.getByDisplayValue('Key thesis on perception.');
    await user.clear(editBox);
    await user.type(editBox, 'Updated thesis');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await db.notes.get('n1'))?.content).toBe('Updated thesis');

    await user.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(onDeleteNote).toHaveBeenCalled();
  });

  it('supports filtering and inline editing in GlobalNotebook', async () => {
    const user = userEvent.setup();
    render(
      <GlobalNotebook
        items={SAMPLE_ITEMS}
        notes={SAMPLE_NOTES}
        onJumpToNote={vi.fn()}
        onDeleteNote={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Timestamps' }));
    expect(screen.queryByText('Key thesis on perception.')).not.toBeInTheDocument();
    expect(screen.getByText('Important quote at 30s.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit note' }));
    const box = screen.getByDisplayValue('Important quote at 30s.');
    await user.clear(box);
    await user.type(box, 'Edited timestamp thought');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await db.notes.get('n2'))?.content).toBe('Edited timestamp thought');
  });

  it('updates marginPx, color mode, and resets defaults in ReaderSettingsSheet', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <ReaderSettingsSheet
        isOpen={true}
        itemType="pdf"
        state={{ ...DEFAULT_READER_STATE, itemId: 'item_a', epaperMode: 'reflow' }}
        wakeActive={false}
        onChange={onChange}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Reader Memory')).toBeInTheDocument();
    expect(screen.getByText('Side Margins')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'OLED Night' }));
    expect(onChange).toHaveBeenCalledWith({ theme: 'oled' });

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_READER_STATE });
  });

  it('supports HTML JS toggle in ReaderSettingsSheet and WishlistView filtering + acquire', async () => {
    const user = userEvent.setup();
    const onHtmlChange = vi.fn();
    render(
      <ReaderSettingsSheet
        isOpen={true}
        itemType="html"
        state={{ ...DEFAULT_READER_STATE, itemId: 'html_1', htmlAllowJs: true }}
        wakeActive={false}
        onChange={onHtmlChange}
        onClose={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Clean Reader' }));
    expect(onHtmlChange).toHaveBeenCalledWith({ htmlAllowJs: false });

    const wishlistItems: WishlistItem[] = [
      {
        id: 'w1',
        title: 'Godel Escher Bach',
        author: 'Douglas Hofstadter',
        format: 'epub',
        priority: 'high',
        tags: ['Philosophy'],
        notes: 'Classic on recursion',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];
    const onAcquire = vi.fn();
    render(
      <WishlistView
        items={wishlistItems}
        onOpenAddModal={vi.fn()}
        onEditItem={vi.fn()}
        onAcquireToLibrary={onAcquire}
      />
    );
    expect(screen.getByText('Godel Escher Bach')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add to Library' }));
    expect(onAcquire).toHaveBeenCalledWith(wishlistItems[0]);
  });
});
