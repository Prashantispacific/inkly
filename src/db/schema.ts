import Dexie, { type Table } from 'dexie';

export type ItemType =
  | 'pdf'
  | 'md'
  | 'html'
  | 'book-capture'
  | 'audio'
  | 'video'
  | 'yt';

export type AnchorType = 'page' | 'pin' | 'text' | 'timestamp';
export type NoteKind = 'note' | 'highlight' | 'bookmark';

export type ReaderTheme = 'kindle' | 'sepia' | 'oled';
export type ReaderFont = 'serif' | 'sans' | 'mono';

export interface LibraryItem {
  id: string;
  title: string;
  author?: string;
  type: ItemType;
  fileUriOrUrl: string; // Storage key ("opfs:...", "blob:...", "cap:...") or YouTube URL
  mimeType?: string;
  fileSize?: number;
  tags: string[]; // Flat shelves (e.g., ["Hindi Lit", "Philosophy"])
  isScanned?: boolean; // Auto-detected for PDFs (< 20 chars/page avg)
  totalUnits?: number; // Total pages, captured pages, or duration in seconds
  progress: number; // 0.0 to 1.0
  lastUnit: number; // Last 1-based page index or playback second
  createdAt: number;
  lastOpenedAt: number;
}

export interface CapturedPage {
  id: string;
  itemId: string;
  orderIndex: number;
  printedPageLabel?: string; // e.g., "p. 42"
  imageUri: string; // Storage key for processed WebP/JPEG
  width?: number;
  height?: number;
  createdAt: number;
}

export interface ReaderState {
  itemId: string; // Primary key (per-item settings memory)
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  fontSize: number; // px (reflowable docs)
  lineHeight: number;
  columnWidthCh: number; // e.g., 48ch - 88ch
  marginPx: number;
  contrast: number; // Slider for scanned PDFs/captures (1.0 - 2.2)
  epaperMode: 'canvas' | 'reflow'; // Per-PDF view mode override
  epaperFilter: boolean; // Toggle adaptive E-Paper ink enhancement
  fitMode: 'width' | 'page'; // Fit page to width (best readability) or whole screen
  canvasZoom: number; // Zoom multiplier for scanned PDFs/captures (0.75 - 2.0)
  splitSpread: boolean; // Double-page spread Left/Right splitter
  spreadSide: 'left' | 'right';
  autoCrop: boolean; // Trim blank outer borders
  playbackRate: number; // 0.75 - 2.5
  lockTouch: boolean; // Prevent accidental zoom/pan/tap jumps
  lockOrientation: 'none' | 'portrait' | 'landscape';
  keepAwake: boolean;
}

export interface AnchorMeta {
  page?: number;
  spreadSide?: 'left' | 'right';
  x?: number; // Normalized 0..1
  y?: number; // Normalized 0..1
  quote?: string;
  occurrenceIndex?: number;
  startTime?: number;
}

export interface Note {
  id: string;
  itemId: string;
  kind: NoteKind;
  anchorType: AnchorType;
  anchorValue: string | number;
  anchorMeta?: AnchorMeta;
  contextLabel: string; // Pre-computed human label ("p. 12", "02:14", or snippet)
  content: string; // Markdown supported
  createdAt: number;
  updatedAt: number;
}

export interface StoredBlob {
  id: string;
  itemId: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

export const DEFAULT_READER_STATE: Omit<ReaderState, 'itemId'> = {
  theme: 'kindle',
  fontFamily: 'serif',
  fontSize: 18,
  lineHeight: 1.68,
  columnWidthCh: 66,
  marginPx: 24,
  contrast: 1.35,
  epaperMode: 'canvas',
  epaperFilter: true,
  fitMode: 'width',
  canvasZoom: 1.0,
  splitSpread: false,
  spreadSide: 'left',
  autoCrop: false,
  playbackRate: 1.0,
  lockTouch: false,
  lockOrientation: 'none',
  keepAwake: false,
};

export class InklyDatabase extends Dexie {
  items!: Table<LibraryItem, string>;
  capturedPages!: Table<CapturedPage, string>;
  readerStates!: Table<ReaderState, string>;
  notes!: Table<Note, string>;
  blobs!: Table<StoredBlob, string>;

  constructor() {
    super('inkly_db');
    this.version(1).stores({
      items: 'id, type, *tags, lastOpenedAt, createdAt',
      capturedPages: 'id, itemId, [itemId+orderIndex], createdAt',
      readerStates: 'itemId',
      notes: 'id, itemId, [itemId+createdAt], anchorType, kind, createdAt',
      blobs: 'id, itemId, createdAt',
    });
  }
}

export const db = new InklyDatabase();

export async function getOrCreateReaderState(
  itemId: string,
  overrides?: Partial<ReaderState>
): Promise<ReaderState> {
  const existing = await db.readerStates.get(itemId);
  if (existing) {
    return {
      ...DEFAULT_READER_STATE,
      ...existing,
      itemId,
    };
  }
  const created: ReaderState = {
    itemId,
    ...DEFAULT_READER_STATE,
    ...overrides,
  };
  await db.readerStates.put(created);
  return created;
}

export async function updateReaderState(
  itemId: string,
  patch: Partial<ReaderState>
): Promise<ReaderState> {
  const current = await getOrCreateReaderState(itemId);
  const next: ReaderState = { ...current, ...patch, itemId };
  await db.readerStates.put(next);
  return next;
}
