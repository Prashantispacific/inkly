# Inkly Agent Guide

Inkly is a local-first e-paper library, reader, media notebook, wishlist, and Capacitor Android app (`app.inkly.reader`). Inspect `package.json` for scripts and `src/` for module layout before changing code.

<br />

---

<br />

## Reference Pointers

- Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing Dexie schema (`src/db/schema.ts`), binary storage/backups (`src/services/`), EPUB/PDF/Canvas/Markdown/HTML engines (`src/engines/`), Web Workers, or Android Capacitor configuration.
- Read [DESIGN.md](DESIGN.md) before modifying theme tokens, control CSS (`src/index.css`), reader chrome, highlighter palettes, shelf/wishlist layouts, or responsive mobile behavior.

<br />

---

<br />

## Hard Constraints & Gotchas

- **TypeScript strictness**: `tsconfig.json` enforces `strict`, `noUnusedLocals`, and `noUnusedParameters`. Always pass `npm run build` (`tsc -b && vite build`).
- **Live `FileList` capture**: Snapshot `Array.from(e.target.files ?? [])` synchronously before any `await` or clearing `input.value = ''`; async `getAppSetting` calls clear live `FileList` objects if awaited first.
- **Per-book state & theme races**: Mutate reader settings only through `updateReaderState(itemId, patch)` in `src/db/schema.ts` (serialized per-item write queue) and keep `ReaderShell` `dirtyKeysRef` tracking so initial async DB reads never overwrite user taps. Updating `globalTheme` from the shelf must call `syncAllReaderThemes(theme)` and set `document.documentElement[data-inkly-theme]`.
- **HTML sandbox & bridge**:
  - When `htmlAllowJs` is `false` (Clean Reader), never include theme/font `styleOpts` in `HtmlSandboxViewport`'s `srcDoc` memo—update `#inkly-theme-style` in place and read `latestStyleRef.current` inside `handleLoad`.
  - When `htmlAllowJs` is `true` (Interactive HTML), keep the React `key` tied to `allowJs` and preserve `INKLY_HTML_BRIDGE_SCRIPT`'s in-memory storage fallback (`localStorage` / `sessionStorage`) inside opaque-origin sandboxes.
  - When clearing text selection in `ReaderShell`, clear both `window.getSelection()` and any active `iframe.contentWindow.getSelection()`.
- **EPUB link safety & scroll loops**: Rewrite internal `<a href>` chapter/fragment targets to `data-inkly-chapter` / `data-inkly-fragment` **before** DOMPurify sanitization in `epubEngine.ts`, and guard `onSubPageProgress` callbacks via refs + equality checks inside `EpubViewport.tsx` `useLayoutEffect` hooks.
- **Canvas coordinates & worker responsiveness**: Map all PDF/capture pins and Highlighter Pen boxes between display space and uncropped page space using `displayToFullPageCoords` and `fullPageToDisplayCoords` (`src/engines/epaperCanvas.ts`) so `autoCrop` and spread splitting never shift saved annotations. Key `pdfCache` raw pages by `${docId}:${page}:${targetWidth}`, avoid re-triggering full page-1 renders when `item.coverUri` is saved, and defer adjacent-page prefetch so rapid theme/zoom interactions render immediately.
- **Smart Reflow fidelity**: Preserve `bodyLeftX` indentation paragraph detection in `extractSmartReflow` (`src/engines/pdfEngine.ts`) alongside vertical gap splits and broken-Unicode detection (`\u0000` / `\uFFFD`).
- **BackHandler & fixed chrome**: Register transient menus, modals, reader sheets, viewports, and filters via `useBackHandler` (`src/hooks/useBackHandler.tsx`) at the appropriate priority level, and avoid placing `backdrop-filter` (`backdrop-blur`) on ancestors of `position: fixed` bottom bars (`<nav>`).
- **Curated library & cache**: Keep `src/services/seedService.ts` free of synthetic placeholder media/notes; respect `dismissedSamples` for both `sample_` and `book_` IDs in `deleteItemCascade`, and bump `CACHE_NAME` in `public/sw.js` alongside `SEED_VERSION` when changing offline cached assets.
- **Capacitor Android builds**: Android Capacitor 7 plugins require **JDK 21** (`JAVA_HOME` pointing to JDK 21) and Android SDK `local.properties`. Run `npx cap sync android` after `npm run build`, and install updates onto a device with `adb install -r` (never `pm clear` on user devices unless resetting storage).

<br />

---

<br />

## Verification Gate

1. `npm run build` passes cleanly (`0` TypeScript errors).
2. `npm test` (`vitest run`) passes all unit and component test suites.
3. `npm run test:e2e` (`playwright test`) passes all 18 desktop and mobile E2E tests without console or page errors.
4. Keep workspace clean: remove generated `test-results/` and `playwright-report/` folders after E2E runs.
