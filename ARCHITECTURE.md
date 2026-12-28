# Inkly — Improved Architecture

**Inkly** is a local-first, minimalist personal library designed for distraction-free reading (`.pdf`, `.md`, `.html`, physical book captures), media playback (audio, video, YouTube), and permanently anchored contextual notes. Built from a single codebase for **Windows 11 (Web/PWA)** and **Android (Capacitor APK)**.

* **Package / Repo Name:** `inkly`
* **Visual Identity:** Matte `#F4F1EA` e-paper background, `#222222` charcoal ink, minimal wordmark with a single ink-dot accent (plus warm Sepia `#EDE3D2` and OLED `#000000` night mode).

---

## Key Architectural Improvements Over Original Draft

1. **Persistent Cross-Platform Binary Storage (`StorageAdapter` + OPFS/IndexedDB + Capacitor):**
   * *Problem:* Ephemeral `URL.createObjectURL(blob)` URLs break across page reloads on Web, and storing raw binaries inside `LibraryItem` bloats memory.
   * *Solution:* Unified `storageService.ts` supporting Origin Private File System (OPFS) on modern browsers with transparent fallback to a dedicated lazy `blobs` Dexie table (never queried during shelf listing), and `@capacitor/filesystem` (`Directory.Data`) when running natively on Android. Object URLs are reference-counted and revoked on unmount. Persistent storage (`navigator.storage.persist()`) is requested automatically.

2. **True Adaptive E-Paper Canvas Engine (Integral Image Thresholding + OLED Inversion + Spread Mapping):**
   * *Problem:* Global thresholds fail on curved book spines and uneven shadows; OLED night mode leaves scanned pages glaringly white.
   * *Solution:* Fast Bradley-Roth integral-image local adaptive thresholding (`epaperCanvas.ts`) combined with contrast scaling, warm `#F4F1EA` / `#EDE3D2` tinting, and true `#000000` / `#E4E0D8` polarity inversion in OLED mode. Includes bounding-box auto-crop with safe margin padding, Left/Right spread splitting into virtual half-pages, and a bounded 5-page LRU bitmap/object-URL cache.

3. **Dual-Mode PDF Engine with Manual Override & Page-Aware Smart Reflow:**
   * Bundled offline `pdfjs-dist` worker (no external CDN dependency).
   * Auto-detects scanned PDFs (`< 20` chars/page avg across pages 1–5), while allowing manual switching between **E-Paper Canvas** and **Smart Reflow** per book in `ReaderState`.
   * Smart Reflow strips repeating header/footer bands across pages, merges broken hyphenated line wraps, and preserves per-page section markers so `p. X / Y` progress and Page Notes remain accurate in both modes.

4. **Sandboxed HTML & Safe Markdown Parity:**
   * `.md` files render via `marked` + `DOMPurify` into the unified E-Paper typography shell with live snippet highlighting.
   * `.html` files are sanitized via `DOMPurify` and rendered inside `<iframe sandbox="allow-same-origin">` (scripts strictly disabled) with dynamic reader theme CSS, scroll progress tracking, and text-selection anchoring.

5. **Resilient Anchored Notes & Full Portability:**
   * Structured `anchorMeta` (`page`, `spreadSide`, `x`, `y`, `quote`, `prefix`, `suffix`, `occurrenceIndex`, `startTime`) alongside `contextLabel` so the global `Notes` workspace renders rich context instantly without parsing source documents.
   * Supports Page Notes, Spatial `(x%, y%)` Long-Press Pin Notes, Text Highlight Notes, Quick Bookmarks, and `-15s` Media Timestamp Notes.
   * One-click **Export Book Notes as `.md`**, **Export All Notes as `.md`**, and **Library Backup / Restore (`.inkly.json`)**.

6. **Interactive YouTube `postMessage` Bridge & Persistent Audio Mini-Player:**
   * `youtube-nocookie.com` embed with `enablejsapi=1` and a zero-dependency `postMessage` bridge to read live playback time, control playback speed, and execute one-tap jumps from `-15s` notes.
   * Native HTML5 `<audio>` / `<video>` with Media Session API (`navigator.mediaSession`) controls and a persistent bottom mini-player that stays active while reading `.pdf`, `.md`, `.html`, or book captures.

7. **Conflict-Free 3×3 Tap Zones, Desktop Shortcuts & Physical Capture Pipeline:**
   * Tap zones yield automatically during text selection, long-press pin placement (`450ms`), or when `lockTouch` is enabled.
   * Dual physical book capture pipeline: live `getUserMedia` camera batch-snapper with instant E-Paper preview + multi-image file picker fallback, page reordering, and printed page labeling.

---

## 1. Tech Stack

* **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS
* **Mobile Wrapper:** Capacitor-ready (`@capacitor/core`, dynamic optional bridge for `@capacitor/filesystem`, `@capacitor/camera`, `@capacitor/screen-orientation`)
* **Local Database:** Dexie.js (IndexedDB) + OPFS/Blob `StorageAdapter`
* **Document Engines:**
  * `pdfjs-dist` (local bundled worker) — Lazy PDF rendering + text extraction
  * `marked` + `DOMPurify` — Safe Markdown & sanitized HTML rendering
  * Sandboxed `<iframe>` (`allow-same-origin` only) — Isolated HTML documents
* **Image Processing:** HTML5 Canvas API (integral-image adaptive thresholding, E-Paper `#F4F1EA` / Sepia / OLED tinting, bounding-box auto-crop, double-page spread splitting)
* **Media:** Native HTML5 `<audio>` / `<video>` + Media Session API + YouTube `oEmbed` & `youtube-nocookie.com` `postMessage` bridge

---

## 2. Storage & Database Schema (`Dexie.js`)

```typescript
export type ItemType = 'pdf' | 'md' | 'html' | 'book-capture' | 'audio' | 'video' | 'yt';
export type AnchorType = 'page' | 'pin' | 'text' | 'timestamp';
export type NoteKind = 'note' | 'highlight' | 'bookmark';

export interface LibraryItem {
  id: string;
  title: string;
  author?: string;
  type: ItemType;
  fileUriOrUrl: string;       // Storage key ("blob:<id>" / "opfs:<path>" / native URI) or YouTube URL
  mimeType?: string;
  fileSize?: number;
  tags: string[];             // Flat shelves (indexed via Dexie *tags)
  isScanned?: boolean;        // Auto-detected for PDFs (< 20 chars/page avg)
  totalUnits?: number;        // Total pages, captured pages, or duration in seconds
  progress: number;           // 0.0 to 1.0
  lastUnit: number;           // Last page (1-based for docs) or playback second
  createdAt: number;
  lastOpenedAt: number;
}

export interface CapturedPage {
  id: string;
  itemId: string;
  orderIndex: number;
  printedPageLabel?: string;
  imageUri: string;           // Storage key for processed WebP/JPEG
  width?: number;
  height?: number;
  createdAt: number;
}

export interface ReaderState {
  itemId: string;
  theme: 'kindle' | 'sepia' | 'oled';
  fontFamily: 'serif' | 'sans' | 'mono';
  fontSize: number;           // px (14 - 28)
  lineHeight: number;         // 1.3 - 2.1
  columnWidthCh: number;      // 48 - 88
  marginPx: number;           // 12 - 64
  contrast: number;           // 1.0 - 2.2
  epaperMode: 'canvas' | 'reflow';
  splitSpread: boolean;
  spreadSide: 'left' | 'right';
  autoCrop: boolean;
  epaperFilter: boolean;      // Toggle adaptive E-Paper ink enhancement
  playbackRate: number;       // 0.75 - 2.5
  lockTouch: boolean;
  lockOrientation: 'none' | 'portrait' | 'landscape';
  keepAwake: boolean;
}

export interface AnchorMeta {
  page?: number;
  spreadSide?: 'left' | 'right';
  x?: number;                 // 0..1 normalized
  y?: number;                 // 0..1 normalized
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
  contextLabel: string;       // e.g., "p. 42", "Pin p. 12", "03:18", or snippet
  content: string;            // Markdown supported
  createdAt: number;
  updatedAt: number;
}
```
