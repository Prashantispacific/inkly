# Inkly

**Inkly** is a local-first, minimalist personal library, reader, and study notebook built for Web/PWA and Android (Capacitor). Read PDFs, sanitized HTML books, Markdown essays, and physical book camera scans offline alongside permanently anchored notes, highlights, and media playback.

## Features

- **E-Paper Aesthetics & 1-Tap Themes**: Matte `#F4F1EA` **E-Paper**, `#EDE3D2` **Sepia**, and `#000000` **OLED Night** modes synchronized across the shelf, PDF canvas, Smart Reflow, and sandboxed HTML books.
- **Dual-Mode PDF Reader**:
  - **E-Paper Canvas**: Web Worker Bradley-Roth adaptive thresholding, color-artwork preservation (`Smart`), auto-crop print margin trimming (default `on`), Left/Right double-page spread splitting, proportional zoom (`75%–300%`) with 2-finger pinch and double-tap zoom, and selectable PDF text overlay.
  - **Smart Reflow**: Extracts readable headings and body prose, detects first-line indented novel paragraphs cleanly, strips repeating headers/footers, and alerts on broken legacy Unicode PDFs.
- **4-Color Highlighter & Spatial Marginalia**:
  - Select text anywhere (`Markdown`, `HTML`, `Smart Reflow`, `PDF Canvas`) for 1-tap `Amber`, `Sage`, `Sky`, or `Rose` highlighting or attach Markdown margin notes.
  - Toggle **Highlighter Pen** in Canvas mode to drag-highlight passages on scanned PDFs and physical Book Captures.
  - Drop normalized `(x%, y%)` spatial pins on PDF/captured pages, quick-bookmark pages, and browse/filter everything in the **Global Notebook** with Markdown export (`.md`).
- **Physical Book Capture**: Live camera batch capture or multi-image import with `90°` rotation, page reordering, live E-Paper contrast/crop processing, and printed page labels.
- **Audio, Video & YouTube Study Player**: HTML5 audio/video with persistent background mini-player and Media Session support, plus a `youtube-nocookie.com` `postMessage` bridge for zero-reload timestamp jumps and `-15s` quick notes.
- **Offline Storage & Portable Backups**: Stored locally in OPFS / IndexedDB (Web) and `@capacitor/filesystem` (Android), with full `.inkly.zip` archive export/import, `.inkly.json` metadata backup, and Android `Documents/Inkly` exports.

## Development & Tests

```bash
npm install
npm run dev        # Start local Vite dev server (http://127.0.0.1:5173)
npm run build      # TypeScript check + production bundle
npm test           # Run Vitest unit & component suites
npm run test:e2e   # Run Playwright desktop & mobile E2E suite
```

## Android (Capacitor) Build

Requires Android SDK and **JDK 21**:

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — Storage adapters, Dexie schema, rendering pipelines, and native bridges.
- [DESIGN.md](DESIGN.md) — Visual tokens, highlighter palette, control styling, typography, and touch layout.
- [AGENTS.md](AGENTS.md) — Implementation constraints and verification gates for coding agents.
