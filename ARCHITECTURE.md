# Inkly — Architecture

**Inkly** is a local-first personal library for distraction-free reading (`.epub`, `.pdf`, `.html`, `.md`, physical book captures), media playback (`audio`, `video`, YouTube), reading wishlists, and anchored contextual notes. One React + TypeScript codebase powers **Web/PWA** and **Android (`app.inkly.reader` via Capacitor 7)**.

<br />

---

<br />

## 1. Tech Stack

- **Frontend:** React 18, TypeScript (`strict`), Vite 6, Tailwind CSS 3, Lucide icons
- **Mobile Wrapper:** Capacitor 7 (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/screen-orientation`)
- **Local Persistence:** Dexie.js 4 (`inkly_db` IndexedDB v3) + OPFS / Dexie `blobs` / Capacitor `Directory.Data` storage adapter
- **Document & Canvas Engines:**
  - `epubEngine.ts` (`fflate` + `DOMPurify`) — Offline EPUB 2/3 OPF/spine/cover parsing, `nav.xhtml` & `toc.ncx` extraction, relative image/CSS blob URL resolution, internal chapter links, full-book search, and highlight injection
  - `pdfjs-dist` (local bundled worker) — Page rasterization, outline extraction, text search, selectable `.textLayer`, and Smart Reflow text extraction
  - `marked` + `DOMPurify` + `INKLY_HTML_BRIDGE_SCRIPT` — Safe Markdown rendering plus dual-mode HTML viewing (opaque-origin interactive `JS On` sandbox with `postMessage` bridge, or script-free `JS Off` e-paper Clean Reader)
  - Dedicated Web Worker (`src/workers/epaperWorker.ts` + `src/engines/epaperCore.ts` + `src/engines/epaperCanvas.ts`) — Integral-image Bradley-Roth thresholding, color-artwork preservation, border auto-crop, and spread splitting with transparent main-thread fallback
- **Backups & Testing:** `fflate` (`.inkly.zip` portable archives), Vitest + Testing Library + `fake-indexeddb`, Playwright (Desktop `1280×800` + Mobile `Pixel 7`)

<br />

---

<br />

## 2. Core Modules

### Cross-Platform Binary Storage & Telemetry (`src/services/storageService.ts`)

- Writes document, cover, and capture binaries to `@capacitor/filesystem` (`Directory.Data` under `inkly/`) on Android, Origin Private File System (`opfs:`) when available on Web, or Dexie's lazy `blobs` table (`blob:`).
- Ref-counts generated Object URLs (`acquireObjectUrl` / `releaseObjectUrl`) so shelf covers and multi-view consumers avoid leaks.
- Caches extracted EPUB/PDF cover thumbnails via `saveImageBlobCoverThumbnail` and `saveCanvasCoverThumbnail`.
- Computes live library footprint metrics via `getLibraryStorageStats()` (`LibraryStorageStats`) surfaced inside `BackupModal`.
- Records deleted starter book IDs (`sample_*` / `book_*`) in `appSettings.dismissedSamples` inside `deleteItemCascade` so removed starter books never respawn silently.

<br />

### EPUB Parsing & Viewport (`src/engines/epubEngine.ts`, `src/components/reader/EpubViewport.tsx`)

- **`parseEpubArchive`**: Unzips `.epub` buffers via `fflate`, parses `META-INF/container.xml`, OPF metadata/manifest/spine/cover, and EPUB 3 `nav.xhtml` or EPUB 2 `toc.ncx` hierarchies.
- **Pre-Sanitization Link Rewriting**: Converts relative internal `<a href>` targets into `data-inkly-chapter` and `data-inkly-fragment` attributes before `DOMPurify` runs so cross-chapter jumps and footnote links survive sanitization safely.
- **Dual Layout**: Renders sanitized chapters in **Paginated** multi-column view (`column-width`, touch swipe & button page flips) or **Continuous Scroll** (`scrolled`), with optional publisher stylesheets (`epubPublisherStyles`) and full-book regex-free substring search (`searchEpubBook`).

<br />

### HTML Dual-Mode Sandbox (`src/engines/docEngine.ts`, `src/components/reader/HtmlSandboxViewport.tsx`)

- **`JS On` (`buildInteractiveHtmlDoc`)**: Preserves original HTML layout, styles, and scripts inside an opaque-origin `<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads">`.
  - Injects `INKLY_HTML_BRIDGE_SCRIPT` with a safe in-memory `localStorage` / `sessionStorage` shim (preventing `SecurityError` crashes in opaque-origin documents) and bidirectional `postMessage` sync for TOC headings, scroll percentage, text search, and selection quotes.
- **`JS Off` (`buildSandboxedHtmlDoc`)**: Re-renders the document inside a script-free `<iframe sandbox="allow-same-origin">` using DOMPurify sanitization and live `#inkly-theme-style` updates for E-Paper/Sepia/OLED reading and 4-color highlights.
- Toggling `htmlAllowJs` remounts the iframe via a React `key` so Chromium/WebView cleanly re-applies sandbox attributes.

<br />

### Adaptive E-Paper & PDF Pipelines (`src/engines/`, `src/components/reader/PdfCanvasViewport.tsx`)

- **Canvas Mode:** Caches raw PDF renders by `${docId}:${page}:${targetWidth}` in a bounded LRU cache (`PdfPageCache`) using width buckets (`1500` / `2200` / `2800`, boosted `1.4×` when `autoCrop` is enabled), then transforms pixels off-thread in `epaperWorker.ts`.
- **Interactive Overlays:** `.textLayer` renders transparent selectable spans overlaid with `<mark class="inkly-highlight" data-hl-color="...">` highlights, alongside normalized uncropped-page coordinates (`displayToFullPageCoords` / `fullPageToDisplayCoords`) for spatial pins and Highlighter Pen rectangular strips (`anchorMeta.rect`).
- **Smart Reflow (`extractSmartReflow`):** Groups runs column-aware, strips repeating headers/footers across sampled pages, detects first-line paragraph indentations (`xStart - bodyLeftX`) even on uniform line-height PDFs, de-hyphenates line wraps, and detects missing ToUnicode CMap glyphs (`\u0000` / `\uFFFD`).

<br />

### Curated Offline Library & Backups (`src/services/seedService.ts`, `public/sw.js`, `src/services/backupService.ts`)

- Seeds 5 public-domain HTML books (`htmlAllowJs: false` Clean Reader default under `public/books/`) plus `public/samples/deewar-me-ek-khidki-rahti-thi.pdf` (`SEED_VERSION = 6`, `CACHE_NAME = 'inkly-shell-v5'`), purging legacy placeholder items and stale service-worker caches on upgrades.
- **`Backup v3`**: `.inkly.zip` (`manifest.json` + binaries) and `.inkly.json` metadata backups export and merge `items`, `notes`, `readerStates`, `capturedPages`, `wishlist`, and `assetMap`; `.md` exports digest per-book or global notes (`Documents/Inkly/` on Android).

<br />

### State Sync & Priority Back Navigation (`src/db/schema.ts`, `src/hooks/useBackHandler.tsx`, `src/hooks/useReaderLocks.ts`)

- `updateReaderState(itemId, patch)` serializes IndexedDB writes per book with an in-memory cache and queue; `ReaderShell` tracks `dirtyKeysRef` so async initial reads never overwrite fast user taps.
- **`BackHandlerProvider` / `useBackHandler(active, onBack, priority)`**: Unifies Web `Escape` keydown and Capacitor Android `backButton` events along a deterministic priority stack (`300` transient overlays/menus -> `250` modals -> `220` reader sheets -> `100` open reader/media view -> `60` active shelf filters/selection -> `50` secondary tabs -> root double-back exit confirmation).
- Screen Wake Lock (`navigator.wakeLock`) and `@capacitor/screen-orientation` preferences restore cleanly on unmount, with `android.adjustMarginsForEdgeToEdge: 'force'` in `capacitor.config.ts`.

<br />

---

<br />

## 3. Database Schema (`src/db/schema.ts`)

```typescript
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
export type AnchorType = 'page' | 'pin' | 'text' | 'timestamp';
export type NoteKind = 'note' | 'highlight' | 'bookmark';
export type HighlightColor = 'amber' | 'green' | 'blue' | 'pink';

export interface LibraryItem {
  id: string;
  title: string;
  author?: string;
  type: ItemType;
  fileUriOrUrl: string;       // "opfs:...", "blob:...", native path, or YouTube URL
  coverUri?: string;
  missingBinary?: boolean;
  mimeType?: string;
  fileSize?: number;
  tags: string[];             // Flat shelves indexed via Dexie *tags
  isScanned?: boolean;
  totalUnits?: number;
  progress: number;           // 0.0 to 1.0
  lastUnit: number;           // 1-based page/chapter index or playback second
  createdAt: number;
  lastOpenedAt: number;
}

export interface WishlistItem {
  id: string;
  title: string;
  author?: string;
  format?: WishlistFormat;
  priority: WishlistPriority;
  tags: string[];             // Wishlist shelves indexed via Dexie *tags
  sourceUrl?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ReaderState {
  itemId: string;
  theme: 'kindle' | 'sepia' | 'oled';
  fontFamily: 'serif' | 'sans' | 'mono';
  fontSize: number;           // 12 - 34 px
  lineHeight: number;         // 1.3 - 2.1
  columnWidthCh: number;      // 48 - 96 ch
  marginPx: number;           // 12 - 64 px
  contrast: number;           // 1.0 - 2.2
  epaperMode: 'canvas' | 'reflow';
  epaperFilter: boolean;
  epaperColorMode: 'smart' | 'crisp' | 'original';
  fitMode: 'width' | 'page';
  canvasZoom: number;         // 0.75 - 3.0
  splitSpread: boolean;
  spreadSide: 'left' | 'right';
  autoCrop: boolean;
  playbackRate: number;
  lockTouch: boolean;
  lockOrientation: 'none' | 'portrait' | 'landscape';
  keepAwake: boolean;
  htmlAllowJs: boolean;
  epubLayout: 'paginated' | 'scrolled';
  epubPublisherStyles: boolean;
}

export interface AnchorMeta {
  page?: number;
  chapterIndex?: number;
  chapterTitle?: string;
  chapterScrollPercent?: number;
  spreadSide?: 'left' | 'right';
  x?: number;
  y?: number;
  rect?: { x: number; y: number; w: number; h: number };
  color?: HighlightColor;
  quote?: string;
  prefix?: string;
  suffix?: string;
  occurrenceIndex?: number;
  scrollPercent?: number;
  startTime?: number;
}
```
