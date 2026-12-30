<div align="center">

<br />

<img src="public/icon.svg" alt="Inkly icon" width="72" height="72" />

# Inkly

**A local-first e-paper library, multi-format reader, study notebook, and wishlist — built for Web/PWA and Android.**

Read **EPUBs**, **PDFs**, **interactive or clean HTML apps & books**, **Markdown essays**, and **scanned book captures** alongside **audio/video lectures**, **4-color highlights**, and **permanently anchored notes** — stored 100% locally on your device.

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-9E472A?style=flat-square&labelColor=ECE8DF)](LICENSE)
[![Platforms](https://img.shields.io/badge/Platform-Web%20PWA%20%7C%20Android%20%28Capacitor%207%29-222222?style=flat-square&labelColor=ECE8DF)](#android-capacitor-build)
[![Formats](https://img.shields.io/badge/Formats-EPUB%20%C2%B7%20PDF%20%C2%B7%20HTML%20%C2%B7%20MD%20%C2%B7%20Media-6B6860?style=flat-square&labelColor=ECE8DF)](#what-inkly-does)
[![Storage](https://img.shields.io/badge/Storage-Local--First%20%28OPFS%20%7C%20IndexedDB%20%7C%20Native%29-222222?style=flat-square&labelColor=ECE8DF)](#offline-storage--backups)

<br />

`epub-reader` &nbsp;·&nbsp; `pdf-epaper` &nbsp;·&nbsp; `interactive-html` &nbsp;·&nbsp; `markdown` &nbsp;·&nbsp; `book-scanner` &nbsp;·&nbsp; `study-notebook` &nbsp;·&nbsp; `wishlist` &nbsp;·&nbsp; `local-first` &nbsp;·&nbsp; `offline-pwa` &nbsp;·&nbsp; `android-capacitor`

<br />

</div>

---

<br />

## What Inkly Does

Inkly brings your books, study HTML artifacts, lecture media, reading backlog, and margin notes together in one quiet, high-contrast workspace — with zero cloud accounts, zero trackers, and instant resume on desktop or phone.

<br />

### Multi-Format Reader

- **Native Offline EPUB Reader**: `fflate`-based EPUB 2/3 archive parser with cover extraction, `nav.xhtml` / `toc.ncx` chapters, internal cross-chapter links, full-book search, **Paginated** multi-column page turns or **Continuous Scroll**, Publisher CSS toggle, and 4-color highlights.
- **Dual-Mode PDF Engine**:
  - **E-Paper Canvas**: Off-thread Web Worker Bradley-Roth adaptive thresholding, color-artwork preservation (`Smart`), print-margin `autoCrop`, double-page `L/R` spread splitting, proportional pinch/double-tap zoom (`75%–300%`), and selectable `.textLayer` highlights.
  - **Smart Reflow**: Extracts readable headings and paragraphs, detects first-line indented novel prose cleanly, strips repeating headers/footers, and alerts on broken legacy Unicode PDFs.
- **HTML Books & Interactive Apps (`JS On` / `JS Off`)**:
  - **JS On (As Made)**: Renders interactive HTML documents inside an isolated opaque-origin sandbox with script execution, safe in-memory `localStorage`/`sessionStorage` shims, `postMessage` TOC/search/scroll sync, and a distraction-free **Full View** shortcut.
  - **JS Off (Clean Reader)**: Switches any HTML file into a DOMPurify-sanitized, typography-tuned e-paper view synchronized with E-Paper, Sepia, and OLED themes.
- **Markdown & Physical Book Captures**: Safe GFM Markdown rendering (`marked` + `DOMPurify`) and multi-photo physical book scans with `90°` rotation, reordering, live contrast/crop processing, and printed page labels.

<br />

### Highlighting, Notes & Media Study

- **4-Color Highlighter & Spatial Marginalia**: Select text anywhere (`EPUB`, `Markdown`, `Clean HTML`, `Smart Reflow`, `PDF Canvas`) for 1-tap `Amber`, `Sage`, `Sky`, or `Rose` highlights, drop normalized `(x%, y%)` spatial pins on canvas/capture pages, or drag freehand Highlighter Pen boxes on scanned pages.
- **Global Notebook & Markdown Export**: Browse, search, filter, and export all book highlights, bookmarks, spatial pins, and timestamped media notes as clean Markdown (`.md`).
- **Audio, Video & YouTube Study Player**: HTML5 audio/video playback with a persistent mini-player, Media Session lock-screen controls, and a `youtube-nocookie.com` `postMessage` bridge for zero-reload timestamp jumps and `-15s` quick notes.

<br />

### Library Space Management & Reading Wish List

- **Editorial Shelf & Index View**: Switch between `2:3` book covers (with clothbound monograms for untitled/uncovered docs) and a compact Index List with file sizes, format filters (`All`, `Books`, `Docs`, `Scans`, `Media`, `Missing`), shelf tags, drag-and-drop file import, and batch tag/delete actions.
- **Reading Wish List**: Track upcoming books, articles, and tools in a dedicated **Wishlist** tab with shelves, priority tiers (`Up Next`, `Soon`, `Someday`), links/notes, and a 1-tap **Acquire** flow into your library.
- **Unified Back Navigation**: Priority-ordered `BackHandler` stack cleanly unwinds active menus, dialogs, reader sheets, viewports, shelf filters, and tabs on Web (`Escape`) and Android hardware/gesture back.

<br />

### Offline Storage & Backups

- Stored locally in **OPFS / IndexedDB** (Web/PWA) and **Native App Storage** (`@capacitor/filesystem` `Directory.Data` on Android), with an on-demand storage usage & index inspector in the Backup modal.
- Export and restore complete **`.inkly.zip`** portable archives (all books, captures, notes, settings, and wishlist) or lightweight **`.inkly.json`** manifests, saved directly to `Documents/Inkly/` on Android.

<br />

---

<br />

## Quick Start

```bash
npm install
npm run dev        # Start Vite dev server (http://127.0.0.1:5173)
```

### Verification Commands

```bash
npm run build      # TypeScript strict check (tsc -b) + production bundle
npm test           # Run Vitest unit & component suites
npm run test:e2e   # Run Playwright desktop (1280x800) & mobile (Pixel 7) E2E tests
```

<br />

---

<br />

## Android (Capacitor) Build

Requires Android SDK and **JDK 21**:

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

<br />

---

<br />

## Project Structure & Documentation

```text
inkly/
├── public/               # App icon, PWA manifest, offline SW, curated HTML & PDF starters
├── e2e/                  # Playwright desktop & mobile verification suite
└── src/
    ├── components/
    │   ├── library/      # Shelf grid/list, Wishlist view/modal, Add, Capture, Edit & Backup UI
    │   ├── media/        # Audio/Video/YouTube study player & persistent mini-player
    │   ├── notes/        # Per-book NoteSheet & Global Notebook
    │   └── reader/       # ReaderShell, Header, Footer, Settings, TOC/Search & format viewports
    ├── db/               # Dexie v3 schema, per-book serialized reader state & app settings
    ├── engines/          # EPUB parser/renderer, PDF/Reflow, HTML/Markdown, E-Paper Canvas
    ├── hooks/            # BackHandler priority stack, Audio player state, Screen/Touch locks
    ├── services/         # Cross-platform binary storage, Backup v3 export/import & seeding
    └── workers/          # Dedicated Web Worker for E-Paper image thresholding & cropping
```

<br />

| Document | Focus |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Storage adapters, Dexie v3 schema, EPUB/PDF/HTML engines, and native bridges |
| [DESIGN.md](DESIGN.md) | Theme tokens, highlighter palette, shelf/wishlist layout, and reader chrome |
| [AGENTS.md](AGENTS.md) | Invariants, hard constraints, and verification gates for contributors & agents |
| [LICENSE](LICENSE) | MIT License terms |

<br />

---

<div align="center">

<sub>Released under the <a href="LICENSE">MIT License</a>.</sub>

</div>
