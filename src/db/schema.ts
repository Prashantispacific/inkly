import Dexie, { type Table } from 'dexie';

export type ItemType =
  | 'pdf'
  | 'epub'
  | 'md'
  | 'html'
  | 'book-capture'
  | 'audio'
  | 'video'
  | 'yt';

export type WishlistPriority = 'high' | 'medium' | 'low';
export type WishlistFormat = ItemType | 'book' | 'article';

export interface WishlistItem {
  id: string;
  title: string;
  author?: string;
  format?: WishlistFormat;
  priority: WishlistPriority;
  tags: string[]; // Shelves
  sourceUrl?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export type AnchorType = 'page' | 'pin' | 'text' | 'timestamp';
export type NoteKind = 'note' | 'highlight' | 'bookmark';
export type HighlightColor = 'amber' | 'green' | 'blue' | 'pink';

export type ReaderTheme = 'kindle' | 'sepia' | 'oled';
export type ReaderFont = 'serif' | 'sans' | 'mono';
export type EpaperColorMode = 'smart' | 'crisp' | 'original';

export interface LibraryItem {
  id: string;
  title: string;
  author?: string;
  type: ItemType;
  fileUriOrUrl: string; // Storage key ("opfs:...", "blob:...", "cap:...") or YouTube URL
  coverUri?: string; // Optional cached lightweight cover thumbnail URI
  missingBinary?: boolean; // True when imported from metadata-only backup awaiting file relink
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
  columnWidthCh: number; // e.g., 48ch - 96ch
  marginPx: number;
  contrast: number; // Slider for scanned PDFs/captures (1.0 - 2.2)
  epaperMode: 'canvas' | 'reflow'; // Per-PDF view mode override
  epaperFilter: boolean; // Toggle adaptive E-Paper ink enhancement
  epaperColorMode: EpaperColorMode; // Smart artwork preservation vs crisp B&W vs original
  fitMode: 'width' | 'page'; // Fit page to width or whole screen
  canvasZoom: number; // Zoom multiplier for scanned PDFs/captures (0.75 - 2.0)
  splitSpread: boolean; // Double-page spread Left/Right splitter
  spreadSide: 'left' | 'right';
  autoCrop: boolean; // Trim blank outer borders
  playbackRate: number; // 0.75 - 2.5
  lockTouch: boolean; // Prevent accidental zoom/pan/tap jumps
  lockOrientation: 'none' | 'portrait' | 'landscape';
  keepAwake: boolean;
  htmlAllowJs: boolean; // Execute scripts & keep original HTML layout when enabled
  epubLayout: 'paginated' | 'scrolled'; // EPUB reading mode
  epubPublisherStyles: boolean; // Respect publisher CSS inside EPUBs
}

export interface AnchorMeta {
  page?: number;
  chapterIndex?: number; // 0-based spine chapter index for EPUB
  chapterTitle?: string;
  chapterScrollPercent?: number;
  spreadSide?: 'left' | 'right';
  x?: number; // Normalized 0..1 relative to uncropped page (or split half when spreadSide is set)
  y?: number; // Normalized 0..1
  rect?: { x: number; y: number; w: number; h: number }; // Normalized 0..1 highlight box on canvas/capture
  color?: HighlightColor;
  quote?: string;
  prefix?: string;
  suffix?: string;
  occurrenceIndex?: number;
  scrollPercent?: number;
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
  blob?: Blob;
  bytes?: Uint8Array;
  createdAt: number;
}

export interface AppSetting {
  key: string;
  value: unknown;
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
  epaperColorMode: 'smart',
  fitMode: 'width',
  canvasZoom: 1.0,
  splitSpread: false,
  spreadSide: 'left',
  autoCrop: true,
  playbackRate: 1.0,
  lockTouch: false,
  lockOrientation: 'none',
  keepAwake: false,
  htmlAllowJs: true,
  epubLayout: 'paginated',
  epubPublisherStyles: false,
};

export class InklyDatabase extends Dexie {
  items!: Table<LibraryItem, string>;
  capturedPages!: Table<CapturedPage, string>;
  readerStates!: Table<ReaderState, string>;
  notes!: Table<Note, string>;
  blobs!: Table<StoredBlob, string>;
  appSettings!: Table<AppSetting, string>;
  wishlist!: Table<WishlistItem, string>;

  constructor() {
    super('inkly_db');
    this.version(1).stores({
      items: 'id, type, *tags, lastOpenedAt, createdAt',
      capturedPages: 'id, itemId, [itemId+orderIndex], createdAt',
      readerStates: 'itemId',
      notes: 'id, itemId, [itemId+createdAt], anchorType, kind, createdAt',
      blobs: 'id, itemId, createdAt',
    });
    this.version(2).stores({
      items: 'id, type, *tags, lastOpenedAt, createdAt',
      capturedPages: 'id, itemId, [itemId+orderIndex], createdAt',
      readerStates: 'itemId',
      notes: 'id, itemId, [itemId+createdAt], anchorType, kind, createdAt',
      blobs: 'id, itemId, createdAt',
      appSettings: 'key',
    });
    this.version(3).stores({
      items: 'id, type, *tags, lastOpenedAt, createdAt',
      capturedPages: 'id, itemId, [itemId+orderIndex], createdAt',
      readerStates: 'itemId',
      notes: 'id, itemId, [itemId+createdAt], anchorType, kind, createdAt',
      blobs: 'id, itemId, createdAt',
      appSettings: 'key',
      wishlist: 'id, priority, *tags, createdAt, updatedAt',
    });
  }
}

export const db = new InklyDatabase();

const readerStateCache = new Map<string, ReaderState>();
const readerWriteQueue = new Map<string, Promise<ReaderState>>();

export async function getOrCreateReaderState(
  itemId: string,
  overrides?: Partial<ReaderState>
): Promise<ReaderState> {
  const existing = await db.readerStates.get(itemId);
  if (existing) {
    const merged: ReaderState = {
      ...DEFAULT_READER_STATE,
      ...existing,
      itemId,
    };
    readerStateCache.set(itemId, merged);
    return merged;
  }
  const created: ReaderState = {
    itemId,
    ...DEFAULT_READER_STATE,
    ...overrides,
  };
  await db.readerStates.put(created);
  readerStateCache.set(itemId, created);
  return created;
}

export function updateReaderState(
  itemId: string,
  patch: Partial<ReaderState>
): Promise<ReaderState> {
  const prevChain = readerWriteQueue.get(itemId) ?? Promise.resolve(undefined as unknown as ReaderState);
  const run = prevChain
    .catch(() => undefined as unknown as ReaderState)
    .then(async () => {
      const current = readerStateCache.get(itemId) ?? (await getOrCreateReaderState(itemId));
      const next: ReaderState = { ...current, ...patch, itemId };
      readerStateCache.set(itemId, next);
      await db.readerStates.put(next);
      return next;
    });
  readerWriteQueue.set(itemId, run);
  return run;
}

export async function syncAllReaderThemes(theme: ReaderTheme): Promise<void> {
  const states = await db.readerStates.toArray();
  if (states.length === 0) return;
  const updated = states.map((s) => {
    const next = { ...s, theme };
    readerStateCache.set(s.itemId, next);
    return next;
  });
  await db.readerStates.bulkPut(updated);
}

export async function getAppSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.appSettings.get(key);
  if (!row || row.value === undefined) return fallback;
  return row.value as T;
}

export async function setAppSetting<T>(key: string, value: T): Promise<void> {
  await db.appSettings.put({ key, value });
}
