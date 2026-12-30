import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { HighlightColor, Note, ReaderFont, ReaderTheme } from '../db/schema';

export const HIGHLIGHT_COLORS: Record<
  HighlightColor,
  { label: string; swatch: string; bgLight: string; bdLight: string; bgDark: string; bdDark: string }
> = {
  amber: {
    label: 'Amber',
    swatch: '#E6B83E',
    bgLight: 'rgba(230, 184, 62, 0.36)',
    bdLight: '#C0881A',
    bgDark: 'rgba(230, 184, 62, 0.28)',
    bdDark: '#E2AC44',
  },
  green: {
    label: 'Sage',
    swatch: '#62AD72',
    bgLight: 'rgba(98, 173, 114, 0.32)',
    bdLight: '#438D53',
    bgDark: 'rgba(108, 189, 125, 0.28)',
    bdDark: '#6DBD7D',
  },
  blue: {
    label: 'Sky',
    swatch: '#5898D6',
    bgLight: 'rgba(88, 152, 214, 0.30)',
    bdLight: '#3C7BBA',
    bgDark: 'rgba(102, 170, 232, 0.28)',
    bdDark: '#66AAE8',
  },
  pink: {
    label: 'Rose',
    swatch: '#D86E86',
    bgLight: 'rgba(216, 110, 134, 0.30)',
    bdLight: '#BA4B66',
    bgDark: 'rgba(229, 126, 150, 0.28)',
    bdDark: '#E57E96',
  },
};

marked.setOptions({
  breaks: false,
  gfm: true,
});

export interface DocTocEntry {
  id: string;
  title: string;
  level: number;
}

export interface DocSearchMatch {
  index: number;
  snippet: string;
  elementId?: string;
}

export const THEME_STYLES: Record<
  ReaderTheme,
  { bg: string; surface: string; ink: string; muted: string; border: string; accent: string; highlight: string }
> = {
  kindle: {
    bg: '#F4F1EA',
    surface: '#ECE8DF',
    ink: '#222222',
    muted: '#6B6860',
    border: '#DDD7CB',
    accent: '#9E472A',
    highlight: 'rgba(214, 179, 92, 0.36)',
  },
  sepia: {
    bg: '#EDE3D2',
    surface: '#E4D8C4',
    ink: '#2B2318',
    muted: '#746755',
    border: '#D4C6AE',
    accent: '#8C3B20',
    highlight: 'rgba(196, 152, 62, 0.34)',
  },
  oled: {
    bg: '#000000',
    surface: '#0F0F0E',
    ink: '#E5E1D8',
    muted: '#969186',
    border: '#282825',
    accent: '#D98A6C',
    highlight: 'rgba(217, 138, 108, 0.28)',
  },
};

const FONT_STACKS: Record<ReaderFont, string> = {
  serif: '"Newsreader", "Charter", Georgia, "Noto Serif Devanagari", serif',
  sans: '"Inter", system-ui, -apple-system, "Noto Sans Devanagari", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, monospace',
};

function collectTextSegments(root: Element): {
  fullText: string;
  segments: Array<{ node: Text; start: number; end: number }>;
} {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('mark.inkly-highlight, pre, script, style')) {
        return NodeFilter.FILTER_REJECT;
      }
      return node.textContent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });

  const segments: Array<{ node: Text; start: number; end: number }> = [];
  let fullText = '';
  let curr = walker.nextNode();
  while (curr) {
    const t = curr as Text;
    const len = t.textContent?.length ?? 0;
    if (len > 0) {
      segments.push({ node: t, start: fullText.length, end: fullText.length + len });
      fullText += t.textContent;
    }
    curr = walker.nextNode();
  }
  return { fullText, segments };
}

function findMatchRange(fullText: string, note: Note): { start: number; end: number } | null {
  const quote = (note.anchorMeta?.quote || String(note.anchorValue || '')).trim();
  if (quote.length < 2) return null;

  const occurrences: number[] = [];
  let searchFrom = 0;
  while (searchFrom < fullText.length) {
    const idx = fullText.indexOf(quote, searchFrom);
    if (idx === -1) break;
    occurrences.push(idx);
    searchFrom = idx + Math.max(1, quote.length);
  }

  if (occurrences.length === 0) {
    // Fallback: collapse whitespace around single-space differences
    const collapsedNeedle = quote.replace(/\s+/g, ' ').trim();
    const parts: string[] = [];
    const indexMap: number[] = [];
    let prevSpace = false;
    for (let i = 0; i < fullText.length; i++) {
      const isWs = /\s/.test(fullText[i]);
      if (isWs) {
        if (!prevSpace) {
          parts.push(' ');
          indexMap.push(i);
          prevSpace = true;
        }
      } else {
        parts.push(fullText[i]);
        indexMap.push(i);
        prevSpace = false;
      }
    }
    const collapsedText = parts.join('');
    const idx = collapsedText.indexOf(collapsedNeedle);
    if (idx === -1) return null;
    const start = indexMap[idx] ?? 0;
    const lastNormIdx = idx + collapsedNeedle.length - 1;
    const end = (indexMap[lastNormIdx] ?? start) + 1;
    return { start, end };
  }

  if (occurrences.length === 1) {
    return { start: occurrences[0], end: occurrences[0] + quote.length };
  }

  const prefix = note.anchorMeta?.prefix;
  const suffix = note.anchorMeta?.suffix;
  if (prefix || suffix) {
    for (const occ of occurrences) {
      const actualPrefix = fullText.slice(Math.max(0, occ - 24), occ);
      const actualSuffix = fullText.slice(occ + quote.length, occ + quote.length + 24);
      const pOk = !prefix || actualPrefix.endsWith(prefix);
      const sOk = !suffix || actualSuffix.startsWith(suffix);
      if (pOk && sOk) {
        return { start: occ, end: occ + quote.length };
      }
    }
  }

  const occIdx = note.anchorMeta?.occurrenceIndex ?? 0;
  const chosen = occurrences[Math.min(Math.max(0, occIdx), occurrences.length - 1)];
  return { start: chosen, end: chosen + quote.length };
}

/**
 * Wraps saved text-anchored notes across inline element boundaries (`<em>`,
 * `<strong>`, `<code>`, `<a>`) without breaking nested HTML or multiple notes
 * sharing the same paragraph.
 */
export function applyHighlightsToElement(root: Element, highlightNotes: Note[]): void {
  const doc = root.ownerDocument;
  const snippets = highlightNotes
    .filter(
      (n) =>
        n.anchorType === 'text' &&
        (n.anchorMeta?.quote || typeof n.anchorValue === 'string') &&
        String(n.anchorMeta?.quote || n.anchorValue).trim().length >= 2
    )
    .slice(0, 60);

  for (const note of snippets) {
    const { fullText, segments } = collectTextSegments(root);
    if (!fullText || segments.length === 0) break;

    const match = findMatchRange(fullText, note);
    if (!match) continue;

    // Collect intersecting text segments and process in reverse order so splits stay valid
    const intersecting = segments.filter(
      (s) => s.end > match.start && s.start < match.end
    );

    for (let i = intersecting.length - 1; i >= 0; i--) {
      const seg = intersecting[i];
      const localStart = Math.max(0, match.start - seg.start);
      const localEnd = Math.min(seg.end - seg.start, match.end - seg.start);
      if (localEnd <= localStart) continue;

      let targetNode = seg.node;
      if (localEnd < (targetNode.textContent?.length ?? 0)) {
        targetNode.splitText(localEnd);
      }
      if (localStart > 0) {
        targetNode = targetNode.splitText(localStart);
      }

      const mark = doc.createElement('mark');
      mark.className = 'inkly-highlight';
      mark.setAttribute('data-note-id', note.id);
      mark.setAttribute('data-hl-color', note.anchorMeta?.color || 'amber');
      mark.setAttribute('tabindex', '0');
      mark.setAttribute('role', 'button');
      mark.setAttribute('aria-label', `Highlight note: ${note.contextLabel}`);
      targetNode.parentNode?.insertBefore(mark, targetNode);
      mark.appendChild(targetNode);
    }
  }
}

/**
 * Assigns deterministic heading IDs (`inkly-h-0`, ...) and extracts a TOC outline.
 */
export function assignHeadingAnchorsAndExtractToc(root: Element): DocTocEntry[] {
  const headings = Array.from(root.querySelectorAll('h1, h2, h3'));
  const toc: DocTocEntry[] = [];
  headings.forEach((el, idx) => {
    const title = el.textContent?.trim();
    if (!title) return;
    const id = `inkly-h-${idx}`;
    el.setAttribute('id', id);
    const level = Number(el.tagName.slice(1)) || 1;
    toc.push({ id, title, level });
  });
  return toc;
}

export function renderSafeMarkdown(
  markdown: string,
  highlightNotes: Note[] = []
): { html: string; toc: DocTocEntry[] } {
  const rawHtml = marked.parse(markdown, { async: false }) as string;
  const clean = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  });

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div id="inkly-root">${clean}</div>`, 'text/html');
  const root = doc.getElementById('inkly-root') ?? doc.body;

  const toc = assignHeadingAnchorsAndExtractToc(root);
  if (highlightNotes.length > 0) {
    applyHighlightsToElement(root, highlightNotes);
  }

  return { html: root.innerHTML, toc };
}

/**
 * Convenience helper when only sanitized HTML string is needed (e.g. note cards).
 */
export function renderNoteMarkdown(markdown: string): string {
  const rawHtml = marked.parse(markdown, { async: false }) as string;
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  });
}

export interface HtmlStyleOptions {
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  fontSize: number;
  lineHeight: number;
  columnWidthCh: number;
  marginPx: number;
}

export function buildThemeStyleCss(opts: HtmlStyleOptions): string {
  const palette = THEME_STYLES[opts.theme];
  const font = FONT_STACKS[opts.fontFamily];
  return `
  :root { color-scheme: ${opts.theme === 'oled' ? 'dark' : 'light'}; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${palette.bg};
    color: ${palette.ink};
    font-family: ${font};
    font-size: ${opts.fontSize}px;
    line-height: ${opts.lineHeight};
    -webkit-font-smoothing: antialiased;
    transition: background-color 150ms ease, color 150ms ease;
  }
  main {
    max-width: ${opts.columnWidthCh}ch;
    margin: 0 auto;
    padding: 28px ${opts.marginPx}px 88px;
    overflow-wrap: break-word;
  }
  h1, h2, h3, h4 { line-height: 1.25; margin-top: 1.5em; margin-bottom: 0.55em; scroll-margin-top: 64px; }
  h1 { font-size: 1.75em; margin-top: 0.3em; }
  p { margin-bottom: 1.1em; }
  a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
  blockquote {
    margin: 1.25em 0;
    padding-left: 1rem;
    border-left: 2px solid ${palette.muted};
    color: ${palette.muted};
    font-style: italic;
  }
  pre, code {
    font-family: "JetBrains Mono", ui-monospace, monospace;
    background: ${opts.theme === 'oled' ? 'rgba(255,255,255,0.08)' : 'rgba(34,34,34,0.06)'};
    border-radius: 4px;
  }
  pre { padding: 0.85rem 1rem; overflow-x: auto; }
  code { padding: 0.1em 0.3em; font-size: 0.9em; }
  img {
    max-width: 100%;
    height: auto;
    border-radius: 4px;
    ${opts.theme === 'oled' ? 'filter: brightness(0.86);' : ''}
  }
  svg { max-width: 100%; height: auto; }
  button svg, a svg { max-width: 1.4em; max-height: 1.4em; vertical-align: middle; }
  table { max-width: 100%; display: block; overflow-x: auto; border-collapse: collapse; }
  th, td { border: 1px solid ${palette.border}; padding: 0.45em 0.65em; text-align: left; }
  hr { border: 0; border-top: 1px solid ${palette.border}; margin: 2em 0; }
  mark.inkly-highlight {
    background-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.amber.bgDark : HIGHLIGHT_COLORS.amber.bgLight};
    color: inherit;
    border-bottom: 1.5px solid ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.amber.bdDark : HIGHLIGHT_COLORS.amber.bdLight};
    border-radius: 2px;
    padding: 0 2px;
    cursor: pointer;
  }
  mark.inkly-highlight[data-hl-color='green'] {
    background-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.green.bgDark : HIGHLIGHT_COLORS.green.bgLight};
    border-bottom-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.green.bdDark : HIGHLIGHT_COLORS.green.bdLight};
  }
  mark.inkly-highlight[data-hl-color='blue'] {
    background-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.blue.bgDark : HIGHLIGHT_COLORS.blue.bgLight};
    border-bottom-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.blue.bdDark : HIGHLIGHT_COLORS.blue.bdLight};
  }
  mark.inkly-highlight[data-hl-color='pink'] {
    background-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.pink.bgDark : HIGHLIGHT_COLORS.pink.bgLight};
    border-bottom-color: ${opts.theme === 'oled' ? HIGHLIGHT_COLORS.pink.bdDark : HIGHLIGHT_COLORS.pink.bdLight};
  }
  mark.inkly-highlight.inkly-pulse {
    outline: 2px solid ${palette.accent};
    outline-offset: 2px;
  }
  `;
}

/**
 * Sanitizes untrusted HTML, extracts TOC headings, injects saved highlights,
 * and embeds live-updatable Inkly E-Paper CSS for `<iframe sandbox="allow-same-origin">`.
 */
export function buildSandboxedHtmlDoc(
  rawHtml: string,
  opts: HtmlStyleOptions,
  highlightNotes: Note[] = []
): { srcDoc: string; toc: DocTocEntry[] } {
  const cleanBody = DOMPurify.sanitize(rawHtml, {
    WHOLE_DOCUMENT: false,
    FORBID_TAGS: ['script', 'style', 'link', 'iframe', 'object', 'embed', 'meta', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  });

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<main>${cleanBody}</main>`, 'text/html');
  const main = doc.querySelector('main') ?? doc.body;
  const toc = assignHeadingAnchorsAndExtractToc(main);
  if (highlightNotes.length > 0) {
    applyHighlightsToElement(main, highlightNotes);
  }

  const srcDoc = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style id="inkly-theme-style">${buildThemeStyleCss(opts)}</style>
</head>
<body>
  <main>${main.innerHTML}</main>
</body>
</html>`;

  return { srcDoc, toc };
}

export function searchTextContent(text: string, query: string): DocSearchMatch[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const lower = text.toLowerCase();
  const matches: DocSearchMatch[] = [];
  let from = 0;
  while (from < lower.length && matches.length < 50) {
    const idx = lower.indexOf(needle, from);
    if (idx === -1) break;
    const start = Math.max(0, idx - 32);
    const end = Math.min(text.length, idx + needle.length + 44);
    matches.push({
      index: matches.length,
      snippet: `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`,
    });
    from = idx + needle.length;
  }
  return matches;
}

const INKLY_HTML_BRIDGE_SCRIPT = `<script data-inkly-bridge="true">
(function () {
  if (window.__inklyBridgeInstalled) return;
  window.__inklyBridgeInstalled = true;

  // Provide isolated in-memory Storage shim if opaque sandbox origin blocks native Storage
  function installSafeStorage(propName) {
    try {
      var test = window[propName];
      var k = '__inkly_probe__';
      test.setItem(k, '1');
      test.removeItem(k);
    } catch (_) {
      var store = Object.create(null);
      var mem = {
        get length() { return Object.keys(store).length; },
        key: function (i) { return Object.keys(store)[i] || null; },
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, String(k)) ? store[String(k)] : null; },
        setItem: function (k, v) { store[String(k)] = String(v); },
        removeItem: function (k) { delete store[String(k)]; },
        clear: function () { store = Object.create(null); }
      };
      try {
        Object.defineProperty(window, propName, { configurable: true, get: function () { return mem; } });
      } catch (__) {}
    }
  }
  installSafeStorage('localStorage');
  installSafeStorage('sessionStorage');

  function post(payload) {
    try { window.parent.postMessage(payload, '*'); } catch (_) {}
  }

  function extractToc() {
    var headings = document.querySelectorAll('h1, h2, h3');
    var toc = [];
    for (var i = 0; i < headings.length; i++) {
      var el = headings[i];
      var title = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!title) continue;
      if (!el.id) el.id = 'inkly-h-' + i;
      var lvl = Number(el.tagName.slice(1)) || 1;
      toc.push({ id: el.id, title: title, level: lvl });
    }
    post({ type: 'inkly:toc', toc: toc });
  }

  var scrollRaf = null;
  function reportScroll() {
    if (scrollRaf !== null) return;
    scrollRaf = requestAnimationFrame(function () {
      scrollRaf = null;
      var docEl = document.documentElement;
      if (!docEl) return;
      var max = docEl.scrollHeight - window.innerHeight;
      if (max > 10) {
        var pct = Math.max(0, Math.min(1, window.scrollY / max));
        post({ type: 'inkly:scroll', pct: pct });
      }
    });
  }

  var selTimer = null;
  function reportSelection() {
    var sel = '';
    try { sel = (window.getSelection() && window.getSelection().toString() || '').trim(); } catch (_) {}
    if (sel.length >= 2) {
      var quote = sel.slice(0, 280);
      var fullText = (document.body && document.body.textContent) || '';
      var idx = fullText.indexOf(quote);
      var occ = 0;
      if (idx > 0) {
        var s = 0;
        while (s < idx) {
          var f = fullText.indexOf(quote, s);
          if (f === -1 || f >= idx) break;
          occ++;
          s = f + quote.length;
        }
      }
      post({
        type: 'inkly:selection',
        selection: {
          quote: quote,
          prefix: idx > -1 ? (fullText.slice(Math.max(0, idx - 24), idx) || undefined) : undefined,
          suffix: idx > -1 ? (fullText.slice(idx + quote.length, idx + quote.length + 24) || undefined) : undefined,
          occurrenceIndex: occ
        }
      });
    } else {
      post({ type: 'inkly:selection', selection: null });
    }
  }

  document.addEventListener('selectionchange', function () {
    if (selTimer !== null) clearTimeout(selTimer);
    selTimer = setTimeout(reportSelection, 160);
  });
  document.addEventListener('mouseup', function () { setTimeout(reportSelection, 40); });
  document.addEventListener('touchend', function () { setTimeout(reportSelection, 130); });
  window.addEventListener('scroll', reportScroll, { passive: true });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') post({ type: 'inkly:key', key: 'Escape' });
  });

  window.addEventListener('message', function (ev) {
    var data = ev.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'inkly:scrollToPct' && typeof data.pct === 'number') {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      if (max > 10) window.scrollTo({ top: Math.round(data.pct * max), behavior: 'auto' });
    } else if (data.type === 'inkly:scrollToElement' && typeof data.id === 'string') {
      var target = document.getElementById(data.id);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (data.type === 'inkly:clearSelection') {
      try { window.getSelection() && window.getSelection().removeAllRanges(); } catch (_) {}
    } else if (data.type === 'inkly:scrollToSearch' && typeof data.query === 'string') {
      var needle = data.query.trim().toLowerCase();
      var occTarget = Number(data.occurrence || 0);
      if (!needle || !document.body) return;
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      var node;
      var count = 0;
      while ((node = walker.nextNode())) {
        var txt = node.textContent || '';
        var low = txt.toLowerCase();
        var pos = 0;
        while (pos < low.length) {
          var found = low.indexOf(needle, pos);
          if (found === -1) break;
          if (count === occTarget) {
            var range = document.createRange();
            range.setStart(node, found);
            range.setEnd(node, found + needle.length);
            var rect = range.getBoundingClientRect();
            window.scrollBy({ top: rect.top - window.innerHeight * 0.35, behavior: 'smooth' });
            try {
              var sel = window.getSelection();
              sel && sel.removeAllRanges();
              sel && sel.addRange(range);
            } catch (_) {}
            return;
          }
          count++;
          pos = found + needle.length;
        }
      }
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', extractToc);
  } else {
    extractToc();
  }
  window.addEventListener('load', extractToc);
})();
</script>`;

/**
 * Prepares a raw HTML document for interactive JS-enabled execution inside an
 * opaque-origin `<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads">`.
 * Preserves author scripts, styles, and markup verbatim while injecting Inkly's
 * isolated storage shim and postMessage reader bridge before user scripts run.
 */
export function buildInteractiveHtmlDoc(rawHtml: string): string {
  const trimmed = rawHtml.trim();
  const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(trimmed);
  const viewportTag = hasViewport
    ? ''
    : '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
  const injection = `${viewportTag}${INKLY_HTML_BRIDGE_SCRIPT}`;

  if (/<head(\s[^>]*)?>/i.test(trimmed)) {
    return trimmed.replace(/<head(\s[^>]*)?>/i, (match) => `${match}\n${injection}`);
  }
  if (/<html(\s[^>]*)?>/i.test(trimmed)) {
    return trimmed.replace(/<html(\s[^>]*)?>/i, (match) => `${match}\n<head>${injection}</head>`);
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
${injection}
</head>
<body>
${rawHtml}
</body>
</html>`;
}

/**
 * Extracts context prefix/suffix & occurrence index for an accurate text highlight anchor.
 */
export function buildTextSelectionAnchorMeta(
  containerText: string,
  quote: string
): { prefix?: string; suffix?: string; occurrenceIndex: number } {
  const trimmed = quote.trim();
  const idx = containerText.indexOf(trimmed);
  if (idx === -1) return { occurrenceIndex: 0 };

  let occurrenceIndex = 0;
  let search = 0;
  while (search < idx) {
    const found = containerText.indexOf(trimmed, search);
    if (found === -1 || found >= idx) break;
    occurrenceIndex++;
    search = found + trimmed.length;
  }

  return {
    prefix: containerText.slice(Math.max(0, idx - 24), idx) || undefined,
    suffix: containerText.slice(idx + trimmed.length, idx + trimmed.length + 24) || undefined,
    occurrenceIndex,
  };
}
