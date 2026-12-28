# Inkly Design System

Inkly is designed around **calm e-paper focus**: matte paper tones, minimal chrome during reading, thumb-accessible mobile controls, and crisp hairline borders without SaaS visual bloat.

---

## 1. Surface Themes (`src/index.css` & `src/engines/docEngine.ts`)

Themes switch via `[data-inkly-theme]` on `<html>` (`document.documentElement`) and app containers, automatically updating CSS custom properties, scrollbar styling, `<option>` menus (`color-scheme`), and live sandboxed HTML iframe stylesheets.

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

- E-Paper mode applies a subtle radial paper grain (`.epaper-grain`).
- Adaptive PDF/scan restoration maps background paper to the theme's `paper` RGB and foreground ink to `ink`, while `Smart` color mode preserves painted book covers and illustrations (`isColorArtworkPixels`).

---

## 2. Highlighter Palette

Supports 4 translucent ink-preserving highlight colors across Markdown, Sandboxed HTML (`data-hl-color`), PDF Smart Reflow, PDF Canvas `.textLayer`, and freehand Highlighter Pen strips (`anchorMeta.rect`):

| Name | Key | Swatch | Light/Sepia Fill | OLED Night Fill |
| --- | --- | --- | --- | --- |
| Amber | `amber` | `#E6B83E` | `rgba(230, 184, 62, 0.36)` | `rgba(230, 184, 62, 0.28)` |
| Sage | `green` | `#62AD72` | `rgba(98, 173, 114, 0.32)` | `rgba(108, 189, 125, 0.28)` |
| Sky | `blue` | `#5898D6` | `rgba(88, 152, 214, 0.30)` | `rgba(102, 170, 232, 0.28)` |
| Rose | `pink` | `#D86E86` | `rgba(216, 110, 134, 0.30)` | `rgba(229, 126, 150, 0.28)` |

PDF Canvas `.textLayer` highlights keep `color: transparent !important` so PDF glyphs beneath remain crisp and selectable across all themes.

---

## 3. Controls, Dropdowns & Borders

Native unstyled controls are overridden in `@layer components` (`src/index.css`):

- **Dropdowns (`select` / `.inkly-select`)**: `appearance: none`, elevated paper surface, `1px solid var(--inkly-border)`, `0.55rem` radius, theme-matched SVG chevron (`--inkly-chevron`), `1.95rem` right padding, `--inkly-control-shadow`, and `--inkly-border-strong` hover states.
- **Segmented Pill Groups (`.inkly-pill-group`)**: Used for the shelf theme switcher (`E-Paper | Sepia | OLED`), Grid/List view toggle, and reader footer zoom/font controls. Replaces native Android OS `<select>` dialogs on the shelf for instant 1-tap theme changes.
- **Boxed Buttons**: Bordered action buttons inherit `--inkly-control-shadow`, hairline border hover tightening, subtle `0.5px` press feedback, and a high-contrast double-ring `--inkly-accent` focus outline on `:focus-visible`.

---

## 4. Library Card & Reader Layout

- **Minimal Metadata**: Shelf cards omit redundant file-size labels, relative timestamps, and tech badges; shelf tags render inline (` · ` separated) below title/author alongside a `2px` cinnabar progress hairline.
- **Reader Chrome (`ReaderHeader` & `ReaderFooter`)**:
  - Top bar (`h-12`): Single-line book title, TOC, Search, Canvas Spatial Pin (`Pin`), Bookmark, Notes counter (`#reader-notes-btn`), 1-tap Theme cycle (`#reader-theme-btn`), desktop Touch Lock, and Settings.
  - Bottom bar (`h-11` + `2px` progress hairline): Page navigation (`p. X / Y`), expandable page scrubber popover, Canvas Highlighter Pen toggle (`#reader-highlighter-btn`), proportional Zoom pill (`75%–300%` with tap-to-reset `100%`), and `Width`/`Fit` toggle (`A-`/`A+` in Reflow).
  - Immersive reading mode slides chrome smoothly out without shifting `<main>` layout (`pt-12 pb-14`), leaving a compact corner pill to restore controls.
- **Proportional Zoom & Touch Gestures**:
  - `PdfCanvasViewport` computes `baseWidth` dynamically via `ResizeObserver` so `100%` fits phone or desktop screens without horizontal overflow and scales proportionally up to `300%`.
  - Supports 2-finger pinch-to-zoom with live CSS transform preview and focal scroll preservation, double-tap `100% <-> 175%` toggle, `1.4×` raster oversampling when `autoCrop` is enabled, and bucketed PDF renders (`1500` / `2200` / `2800`).
- **Android Edge-to-Edge**: `capacitor.config.ts` sets `android.adjustMarginsForEdgeToEdge: 'force'` so Android 15/16 status and navigation bars never overlap header or footer controls.
