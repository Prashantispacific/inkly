import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { Note, ReaderFont, ReaderTheme } from '../db/schema';

marked.setOptions({
  breaks: false,
  gfm: true,
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtmlAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderSafeMarkdown(markdown: string, highlightNotes: Note[] = []): string {
  const rawHtml = marked.parse(markdown, { async: false }) as string;
  let clean = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  });

  // Inject subtle highlight marks for saved text-anchored notes
  const snippets = highlightNotes
    .filter((n) => n.anchorType === 'text' && typeof n.anchorValue === 'string' && n.anchorValue.trim().length > 2)
    .slice(0, 40);

  if (snippets.length > 0) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(clean, 'text/html');
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE && current.textContent?.trim()) {
        textNodes.push(current as Text);
      }
      current = walker.nextNode();
    }

    for (const note of snippets) {
      const needle = String(note.anchorValue).trim();
      const regex = new RegExp(escapeRegExp(needle));
      for (const node of textNodes) {
        const text = node.textContent || '';
        const match = regex.exec(text);
        if (match && node.parentNode) {
          const before = document.createTextNode(text.slice(0, match.index));
          const mark = doc.createElement('mark');
          mark.className = 'inkly-highlight';
          mark.setAttribute('data-note-id', escapeHtmlAttr(note.id));
          mark.textContent = match[0];
          const after = document.createTextNode(text.slice(match.index + match[0].length));
          const parent = node.parentNode;
          parent.insertBefore(before, node);
          parent.insertBefore(mark, node);
          parent.insertBefore(after, node);
          parent.removeChild(node);
          break;
        }
      }
    }
    clean = doc.body.innerHTML;
  }

  return clean;
}

const THEME_STYLES: Record<ReaderTheme, { bg: string; ink: string; muted: string; border: string }> = {
  kindle: { bg: '#F4F1EA', ink: '#222222', muted: '#6B6860', border: '#DDD7CB' },
  sepia: { bg: '#EDE3D2', ink: '#2B2318', muted: '#746755', border: '#D7CBB6' },
  oled: { bg: '#000000', ink: '#E5E1D8', muted: '#8C887E', border: '#262626' },
};

const FONT_STACKS: Record<ReaderFont, string> = {
  serif: '"Newsreader", "Charter", Georgia, serif',
  sans: '"Inter", system-ui, -apple-system, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, monospace',
};

/**
 * Sanitizes untrusted HTML and injects Inkly E-Paper reading CSS for rendering
 * inside `<iframe sandbox="allow-same-origin">` (JS strictly disabled).
 */
export function buildSandboxedHtmlDoc(
  rawHtml: string,
  opts: {
    theme: ReaderTheme;
    fontFamily: ReaderFont;
    fontSize: number;
    lineHeight: number;
    columnWidthCh: number;
    marginPx: number;
  }
): string {
  const palette = THEME_STYLES[opts.theme];
  const font = FONT_STACKS[opts.fontFamily];

  const cleanBody = DOMPurify.sanitize(rawHtml, {
    WHOLE_DOCUMENT: false,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'meta', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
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
  }
  main {
    max-width: ${opts.columnWidthCh}ch;
    margin: 0 auto;
    padding: 40px ${opts.marginPx}px 88px;
  }
  h1, h2, h3, h4 { line-height: 1.25; margin-top: 1.5em; margin-bottom: 0.55em; }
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
  img { max-width: 100%; height: auto; border-radius: 4px; }
  hr { border: 0; border-top: 1px solid ${palette.border}; margin: 2em 0; }
</style>
</head>
<body>
  <main>${cleanBody}</main>
</body>
</html>`;
}
