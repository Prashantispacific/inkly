# Inkly Agent Guide

Inkly is a local-first e-paper library, reader, media notebook, and Capacitor Android app (`app.inkly.reader`). Inspect `package.json` for scripts and `src/` for module layout before changing code.

## Reference Pointers

- Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing Dexie schema (`src/db/schema.ts`), binary storage/backups (`src/services/`), PDF/Canvas/Markdown/HTML engines (`src/engines/`), Web Workers, or Android Capacitor configuration.
- Read [DESIGN.md](DESIGN.md) before modifying theme tokens, control CSS (`src/index.css`), reader chrome, highlighter palettes, zoom layout, or responsive mobile behavior.

## Hard Constraints & Gotchas

- **TypeScript strictness**: `tsconfig.json` enforces `strict`, `noUnusedLocals`, and `noUnusedParameters`. Always pass `npm run build` (`tsc -b && vite build`).
- **Live `FileList` capture**: Snapshot `Array.from(e.target.files ?? [])` synchronously before any `await` or clearing `input.value = ''`; async `getAppSetting` calls clear live `FileList` objects if awaited first.
- **Per-book state & theme races**: Mutate reader settings only through `updateReaderState(itemId, patch)` in `src/db/schema.ts` (serialized per-item write queue) and keep `ReaderShell` `dirtyKeysRef` tracking so initial async DB reads never overwrite user taps. Updating `globalTheme` from the shelf must call `syncAllReaderThemes(theme)` and set `document.documentElement[data-inkly-theme]`.
- **HTML sandbox scroll preservation**: Never include theme/font `styleOpts` in `HtmlSandboxViewport`'s `srcDoc` memo—update `#inkly-theme-style` in place and read `latestStyleRef.current` inside `handleLoad`. When clearing text selection in `ReaderShell`, clear both `window.getSelection()` and any active `iframe.contentWindow.getSelection()`.
- **Canvas coordinates & worker responsiveness**: Map all PDF/capture pins and Highlighter Pen boxes between display space and uncropped page space using `displayToFullPageCoords` and `fullPageToDisplayCoords` (`src/engines/epaperCanvas.ts`) so `autoCrop` and spread splitting never shift saved annotations. Key `pdfCache` raw pages by `${docId}:${page}:${targetWidth}`, and keep adjacent-page prefetch deferred so rapid theme/zoom interactions render immediately.
- **Smart Reflow fidelity**: Preserve `bodyLeftX` indentation paragraph detection in `extractSmartReflow` (`src/engines/pdfEngine.ts`) alongside vertical gap splits and broken-Unicode detection (`\u0000` / `\uFFFD`).
- **Curated library & cache**: Keep `src/services/seedService.ts` free of synthetic placeholder media/notes; respect `dismissedSamples` for both `sample_` and `book_` IDs in `deleteItemCascade`, and bump `CACHE_NAME` in `public/sw.js` alongside `SEED_VERSION` when changing offline cached assets.
- **Capacitor Android builds**: Android Capacitor 7 plugins require **JDK 21** (`JAVA_HOME` pointing to JDK 21) and Android SDK `local.properties`. Run `npx cap sync android` after `npm run build`, and install updates onto a device with `adb install -r` (never `pm clear` on user devices unless resetting storage).

## Verification Gate

1. `npm run build` passes cleanly (`0` TypeScript errors).
2. `npm test` (`vitest run`) passes all unit/component suites.
3. `npm run test:e2e` (`playwright test`) passes all 12 desktop and mobile E2E tests without console or page errors.
4. Keep workspace clean: remove generated `test-results/` and `playwright-report/` folders after E2E runs.
