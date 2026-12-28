# Inkly — Architecture

**Inkly** is a local-first personal library for distraction-free reading (`.pdf`, `.md`, `.html`, physical book captures), media playback (`audio`, `video`, YouTube), and anchored contextual notes. One React + TypeScript codebase powers **Web/PWA** and **Android (`app.inkly.reader` via Capacitor 7)**.

---

## 1. Tech Stack

- **Frontend:** React 18, TypeScript (`strict`), Vite 6, Tailwind CSS 3, Lucide icons
- **Mobile Wrapper:** Capacitor 7 (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/screen-orientation`)
- **Local Persistence:** Dexie.js 4 (`inkly_db` IndexedDB) + OPFS / Dexie `blobs` / Capacitor `Directory.Data` storage adapter
- **Document & Canvas Engines:**
  - `pdfjs-dist` (local bundled worker) — Page rasterization, outline extraction, text search, selectable `.textLayer`, and Smart Reflow text extraction
  - `marked` + `DOMPurify` — Safe Markdown rendering and script-free `<iframe sandbox="allow-same-origin">` HTML books
  - Dedicated Web Worker (`src/workers/epaperWorker.ts` + `src/engines/epaperCore.ts` + `src/engines/epaperCanvas.ts`) — Integral-image Bradley-Roth thresholding, color-artwork preservation, border auto-crop, and spread splitting with transparent main-thread fallback
- **Backups & Testing:** `fflate` (`.inkly.zip` portable archives), Vitest + Testing Library + `fake-indexeddb`, Playwright (Desktop `1280×800` + Mobile `Pixel 7`)

---

## 2. Core Modules

### Cross-Platform Binary Storage (`src/services/storageService.ts`)
- Writes document/media/capture binaries to `@capacitor/filesystem` (`Directory.Data` under `inkly/`) on Android, Origin Private File System (`opfs:`) when available on Web, or Dexie's lazy `blobs` table (`blob:`).
- Ref-counts generated Object URLs (`acquireObjectUrl` / `releaseObjectUrl`) so shelf thumbnails and multi-view consumers avoid leaks.
- Tracks deleted starter book IDs (`sample_*` / `book_*`) in `appSettings.dismissedSamples` inside `deleteItemCascade` so removed starter books never respawn silently.

### Curated Offline Library & Cache (`src/services/seedService.ts`, `public/sw.js`)
- Seeds curated public-domain HTML classics (`public/books/`: *The Problems of Philosophy*, *Relativity: The Special and General Theory*, *The Communist Manifesto*, *Meditations*, *Communism: Theory, History, and Critical Perspectives*) and `public/samples/deewar-me-ek-khidki-rahti-thi.pdf` on first launch cleanly with zero pre-seeded fake notes.
- Upgrades from older seeded versions automatically purge legacy placeholder items/notes and stale Cache Storage entries (`clearAppCaches()`).

### Portable Backups & Exports (`src/services/backupService.ts`, `src/utils/exportNotes.ts`)
- `.inkly.zip`: Archives `manifest.json` (`items`, `notes`, `readerStates`, `capturedPages`, `assetMap`) plus all local binary assets via `fflate`.
- `.inkly.json` & `.md`: Exports lightweight metadata backups and per-book / global Markdown note digests. On Android native builds, exports write cleanly into `Documents/Inkly/` via `@capacitor/filesystem`.

### Adaptive E-Paper & PDF Pipelines (`src/engines/`, `src/components/reader/PdfCanvasViewport.tsx`)
- **Canvas Mode:** Caches raw PDF renders by `${docId}:${page}:${targetWidth}` in a bounded LRU cache (`PdfPageCache`) using width buckets (`1500` / `2200` / `2800`, boosted `1.4×` when `autoCrop` is enabled), then transforms pixels off-thread in `epaperWorker.ts`.
- **Interactive Overlays:** `.textLayer` renders transparent selectable spans overlaid with `<mark class="inkly-highlight" data-hl-color="...">` highlights, alongside normalized uncropped-page coordinates (`displayToFullPageCoords` / `fullPageToDisplayCoords`) for spatial pins and Highlighter Pen rectangular strips (`anchorMeta.rect`).
- **Smart Reflow (`extractSmartReflow`):** Groups runs column-aware, strips repeating headers/footers across sampled pages, detects first-line paragraph indentations (`xStart - bodyLeftX`) even on uniform line-height PDFs, de-hyphenates line wraps, and detects missing ToUnicode CMap glyphs (`\u0000` / `\uFFFD`).

### State Synchronization (`src/db/schema.ts`, `src/components/reader/ReaderShell.tsx`)
- `updateReaderState(itemId, patch)` serializes IndexedDB writes per book with an in-memory cache and queue to prevent race conditions during rapid theme/zoom/contrast toggles.
- `ReaderShell` tracks dirty keys (`dirtyKeysRef`) so async initial state loading never overwrites immediate user interactions.

### Native Android Integrations (`capacitor.config.ts`, `src/App.tsx`, `src/hooks/useReaderLocks.ts`)
- Hardware Back button navigation closes active modals, returns from `#read/...` or `#media/...` to `#shelf`, resets active tabs, or exits cleanly via `@capacitor/app`.
- Screen Wake Lock (`navigator.wakeLock`) and `@capacitor/screen-orientation` lock preferences restore cleanly on reader unmount.
- `android.adjustMarginsForEdgeToEdge: 'force'` ensures Android 15/16 system bars never overlap reader chrome.

---

## 3. Database Schema (`src/db/schema.ts`)

```typescript
export type ItemType = 'pdf' | 'md' | 'html' | 'book-capture' | 'audio' | 'video' | 'yt';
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
  lastUnit: number;           // 1-based page index or playback second
  createdAt: number;
  lastOpenedAt: number;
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
}

export interface AnchorMeta {
  page?: number;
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
