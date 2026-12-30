# Inkly Design System

Inkly is built around **calm e-paper focus**: warm matte paper surfaces, crisp hairline borders, generous breathing space on the shelf, and uncluttered chrome inside the reader so attention stays on the page.

<br />

---

<br />

## 1. Surface Themes (`src/index.css` & `src/engines/docEngine.ts`)

Themes switch globally via `[data-inkly-theme]` on `<html>` (`document.documentElement`) and app containers, synchronously updating CSS custom properties, scrollbars, `<option>` menus (`color-scheme`), and live Clean Reader / EPUB stylesheets.

| Token | E-Paper (`kindle`) | Sepia (`sepia`) | OLED Night (`oled`) |
| --- | --- | --- | --- |
| `--inkly-bg` | `#F4F1EA` | `#EDE3D2` | `#000000` |
| `--inkly-surface` | `#ECE8DF` | `#E4D8C4` | `#0F0F0E` |
| `--inkly-elevated` | `#F9F7F2` | `#F3EBDC` | `#161614` |
| `--inkly-ink` | `#222222` | `#2B2318` | `#E5E1D8` |
| `--inkly-muted` | `#6B6860` | `#746755` | `#969186` |
| `--inkly-border` | `#D8D1C4` | `#CEBFA6` | `#30302C` |
| `--inkly-border-strong` | `#B9B0A0` | `#AC9A7E` | `#4A4943` |
| `--inkly-accent` | `#9E472A` | `#8C3B20` | `#D98A6C` |

- E-Paper mode layers a subtle radial paper grain (`.epaper-grain`).
- Card thumbnails and floating controls use `--inkly-cover-shadow` and `--inkly-control-shadow` calibrated per palette.
- Adaptive PDF/scan restoration maps background paper to the theme's `paper` RGB and foreground ink to `ink`, while `Smart` color mode preserves painted book covers and illustrations (`isColorArtworkPixels`).

<br />

---

<br />

## 2. Highlighter Palette

Supports 4 translucent ink-preserving highlight colors across **EPUB**, **Markdown**, **Clean HTML (`data-hl-color`)**, **PDF Smart Reflow**, **PDF Canvas `.textLayer`**, and freehand **Highlighter Pen** strips (`anchorMeta.rect`):

| Name | Key | Swatch | Light / Sepia Fill | OLED Night Fill |
| --- | --- | --- | --- | --- |
| Amber | `amber` | `#E6B83E` | `rgba(230, 184, 62, 0.36)` | `rgba(230, 184, 62, 0.28)` |
| Sage | `green` | `#62AD72` | `rgba(98, 173, 114, 0.32)` | `rgba(108, 189, 125, 0.28)` |
| Sky | `blue` | `#5898D6` | `rgba(88, 152, 214, 0.30)` | `rgba(102, 170, 232, 0.28)` |
| Rose | `pink` | `#D86E86` | `rgba(216, 110, 134, 0.30)` | `rgba(229, 126, 150, 0.28)` |

PDF Canvas `.textLayer` highlights preserve `color: transparent !important` so native glyphs beneath remain razor-sharp and selectable across themes.

<br />

---

<br />

## 3. Controls, Dropdowns & Navigation

Native controls are unified in `@layer components` (`src/index.css`) and kept aligned (`h-9` control rows on desktop toolbars):

- **Dropdowns (`select` / `.inkly-select`)**: `appearance: none`, elevated paper surface, `1px solid var(--inkly-border)`, `0.55rem` radius, theme-matched SVG chevron (`--inkly-chevron`), `--inkly-control-shadow`, and `--inkly-border-strong` hover states.
- **Segmented Pill Groups (`.inkly-pill-group`)**: Used for shelf theme switching (`E-Paper | Sepia | OLED`), Grid/List toggles, and reader footer zoom/font steppers.
- **Responsive Navigation (`src/App.tsx`)**:
  - Desktop (`>= md`): Clean top bar (`max-w-7xl`) with centered tabs (`Library`, `Books`, `Media`, `Wishlist`, `Notes`), theme pill switcher, and `Backup` / `Capture` / `Add` actions.
  - Mobile (`< md`): Single `<nav>` docked cleanly as a 5-tab fixed bottom navigation bar (`Library`, `Books`, `Media`, `Wishlist`, `Notes`) without parent `backdrop-filter` containing-block traps.

<br />

---

<br />

## 4. Shelf, Wishlist & Space Management

- **Editorial `2:3` Cover Grid & Index List (`LibraryShelf.tsx`)**:
  - Displays cached PDF/EPUB/Capture covers with `--inkly-cover-shadow` or typographic clothbound monograms when no bitmap cover is attached.
  - Keeps card action menus (`...`) decoupled as siblings outside interactive card surfaces for clean keyboard/screen-reader accessibility.
  - **Index List Mode**: Compact rows displaying title, author, format pill, shelf tags, progress bar, and stored byte size for clear space awareness.
  - **Space & Shelf Tools**: Format filter chips (`All`, `Books`, `Docs`, `Scans`, `Media`, `Missing`), shelf filter pills, batch select (`Tag`, `Remove`), drag-and-drop file import, and a visual local storage breakdown inside `BackupModal`.
- **Reading Wish List (`WishlistView.tsx`, `WishlistModal.tsx`)**:
  - Priority badges (`Up Next`, `Soon`, `Someday`), shelf filter pills, reference links/notes, and direct `Acquire` pre-fill into `AddModal`.

<br />

---

<br />

## 5. Reader Layout & Chrome

- **Viewport Framing (`ReaderShell.tsx`)**: Uses a `100dvh` flex-column layout so header and footer chrome frame the reading surface without overlapping text or requiring brittle padding hacks.
- **Reader Header (`ReaderHeader.tsx`, `h-12`)**: Single-line book title + subtle subtitle, contextual mode toggles (`JS On` / `JS Off` for HTML, `Canvas` / `Reflow` for PDF, `Pages` / `Scroll` for EPUB), TOC, Search, Canvas Spatial Pin (`Pin`), Bookmark, Notes drawer (`#reader-notes-btn`), 1-tap Theme cycle (`#reader-theme-btn`), desktop Touch Lock, and Settings.
- **Reader Footer (`ReaderFooter.tsx`, `h-12`)**:
  - Top `2px` cinnabar progress hairline above page/chapter navigation (`p. X / Y` or `Ch. X / Y`), expandable page scrubber popover (plus inline desktop scrubber bar), Canvas Highlighter Pen toggle (`#reader-highlighter-btn`), proportional Zoom/Font pill, and interactive HTML **Full View** chrome-hide trigger.
  - Hiding chrome collapses header/footer smoothly and leaves a quiet corner restore pill (`bottom-2.5 right-2.5`).
- **Live-Preview Settings Sheet (`ReaderSettingsSheet.tsx`)**: Anchored compactly (`max-h-[62dvh]` on mobile drawer, `sm:w-96` floating card on desktop without dark backdrop dim) so typography, contrast, layout, and JS toggles preview live on the underlying page.
- **Proportional Zoom & Android Edge-to-Edge**: `PdfCanvasViewport` computes `baseWidth` via `ResizeObserver` with pinch/double-tap zoom (`75%–300%`) and `1.4×` auto-crop oversampling; `capacitor.config.ts` sets `android.adjustMarginsForEdgeToEdge: 'force'` for clean Android 15/16 system bar clearance.
