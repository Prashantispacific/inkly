import { strFromU8, unzipSync } from 'fflate';
import DOMPurify from 'dompurify';
import type { Note } from '../db/schema';
import { applyHighlightsToElement, buildThemeStyleCss, type HtmlStyleOptions } from './docEngine';

export interface EpubSpineItem {
  index: number;
  id: string;
  href: string; // Normalized archive path
  mediaType: string;
  title?: string;
}

export interface EpubTocEntry {
  id: string;
  title: string;
  level: number;
  chapterIndex: number;
  fragmentId?: string;
}

export interface EpubSearchMatch {
  chapterIndex: number;
  chapterTitle: string;
  snippet: string;
  matchIndex: number;
}

export interface ParsedEpubBook {
  title: string;
  author?: string;
  language?: string;
  opfDir: string;
  spine: EpubSpineItem[];
  toc: EpubTocEntry[];
  coverBlob?: Blob;
  getFileBytes: (archivePath: string) => Uint8Array | undefined;
  getFileText: (archivePath: string) => string | undefined;
  getChapterPlainText: (chapterIndex: number) => string;
  getAssetObjectUrl: (archivePath: string, mimeHint?: string) => string | null;
  dispose: () => void;
}

function normalizeZipPath(path: string): string {
  const cleaned = path.replace(/\\/g, '/').split('#')[0].split('?')[0];
  const parts = cleaned.split('/');
  const out: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      out.pop();
    } else {
      out.push(seg);
    }
  }
  return out.join('/');
}

function dirname(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

export function resolveEpubRelativePath(baseFilePath: string, relativeHref: string): {
  path: string;
  fragment?: string;
} {
  const hashIdx = relativeHref.indexOf('#');
  const rawPath = hashIdx === -1 ? relativeHref : relativeHref.slice(0, hashIdx);
  const fragment = hashIdx === -1 ? undefined : relativeHref.slice(hashIdx + 1) || undefined;

  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    // Keep original if malformed percent-encoding
  }

  if (!decoded.trim()) {
    return { path: normalizeZipPath(baseFilePath), fragment };
  }
  if (decoded.startsWith('/')) {
    return { path: normalizeZipPath(decoded.slice(1)), fragment };
  }
  const baseDir = dirname(baseFilePath);
  return {
    path: normalizeZipPath(baseDir ? `${baseDir}/${decoded}` : decoded),
    fragment,
  };
}

function findAllByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const out: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const name = (el.localName || el.tagName).toLowerCase();
    const colonIdx = name.indexOf(':');
    const bare = colonIdx === -1 ? name : name.slice(colonIdx + 1);
    if (bare === target) out.push(el);
  }
  return out;
}

function findFirstByLocalName(root: Document | Element, localName: string): Element | null {
  const target = localName.toLowerCase();
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const name = (el.localName || el.tagName).toLowerCase();
    const colonIdx = name.indexOf(':');
    const bare = colonIdx === -1 ? name : name.slice(colonIdx + 1);
    if (bare === target) return el;
  }
  return null;
}

function parseXmlOrHtml(xmlText: string): Document {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const parserErr = xmlDoc.getElementsByTagName('parsererror');
  if (parserErr.length === 0 && xmlDoc.documentElement) {
    return xmlDoc;
  }
  return parser.parseFromString(xmlText, 'text/html');
}

function parseChapterDoc(xhtmlText: string): Document {
  const cleaned = xhtmlText.replace(/^\s*<\?xml[^>]*\?>/i, '');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(cleaned, 'application/xhtml+xml');
  const parserErr = xmlDoc.getElementsByTagName('parsererror');
  if (parserErr.length === 0 && xmlDoc.documentElement) {
    return xmlDoc;
  }
  return parser.parseFromString(cleaned, 'text/html');
}

function guessMimeFromPath(path: string, fallback = 'application/octet-stream'): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.css')) return 'text/css';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  if (lower.endsWith('.xhtml') || lower.endsWith('.html') || lower.endsWith('.htm')) {
    return 'application/xhtml+xml';
  }
  return fallback;
}

function stripXmlAndHtmlToText(raw: string): string {
  const doc = parseChapterDoc(raw);
  const body = doc.body || findFirstByLocalName(doc, 'body') || doc.documentElement;
  return (body?.textContent || '').replace(/\s+/g, ' ').trim();
}

function parseNavXhtmlToc(
  navText: string,
  navPath: string,
  spineIndexByPath: Map<string, number>
): EpubTocEntry[] {
  const doc = parseChapterDoc(navText);
  const navs = findAllByLocalName(doc, 'nav');
  let targetNav: Element | null = null;
  for (const nav of navs) {
    const epubType = (
      nav.getAttribute('epub:type') ||
      nav.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ||
      nav.getAttribute('role') ||
      ''
    ).toLowerCase();
    if (epubType.includes('toc')) {
      targetNav = nav;
      break;
    }
  }
  if (!targetNav) targetNav = navs[0] ?? null;
  if (!targetNav) return [];

  const entries: EpubTocEntry[] = [];
  let counter = 0;

  const walkList = (olEl: Element, level: number) => {
    const children = Array.from(olEl.children);
    for (const child of children) {
      if ((child.localName || child.tagName).toLowerCase() !== 'li') continue;
      const anchor = Array.from(child.children).find(
        (c) => (c.localName || c.tagName).toLowerCase() === 'a'
      );
      const span = Array.from(child.children).find(
        (c) => (c.localName || c.tagName).toLowerCase() === 'span'
      );
      const label = (anchor?.textContent || span?.textContent || '').replace(/\s+/g, ' ').trim();
      const href = anchor?.getAttribute('href') || '';
      if (label && href) {
        const resolved = resolveEpubRelativePath(navPath, href);
        const chapterIndex =
          spineIndexByPath.get(resolved.path) ??
          spineIndexByPath.get(resolved.path.toLowerCase()) ??
          -1;
        if (chapterIndex >= 0) {
          entries.push({
            id: `epub-toc-${counter++}`,
            title: label,
            level: Math.min(3, level),
            chapterIndex,
            fragmentId: resolved.fragment,
          });
        }
      }

      const subLists = Array.from(child.children).filter((c) => {
        const tag = (c.localName || c.tagName).toLowerCase();
        return tag === 'ol' || tag === 'ul';
      });
      for (const sub of subLists) {
        if (entries.length < 400) {
          walkList(sub, level + 1);
        }
      }
    }
  };

  const topList = findFirstByLocalName(targetNav, 'ol') ?? findFirstByLocalName(targetNav, 'ul');
  if (topList) walkList(topList, 1);
  return entries;
}

function parseNcxToc(
  ncxText: string,
  ncxPath: string,
  spineIndexByPath: Map<string, number>
): EpubTocEntry[] {
  const doc = parseXmlOrHtml(ncxText);
  const navMap = findFirstByLocalName(doc, 'navMap');
  if (!navMap) return [];

  const entries: EpubTocEntry[] = [];
  let counter = 0;

  const walkNavPoints = (parent: Element, level: number) => {
    for (const child of Array.from(parent.children)) {
      if ((child.localName || child.tagName).toLowerCase() !== 'navpoint') continue;
      const navLabel = Array.from(child.children).find(
        (c) => (c.localName || c.tagName).toLowerCase() === 'navlabel'
      );
      const labelTextEl = navLabel ? findFirstByLocalName(navLabel, 'text') : null;
      const contentEl = Array.from(child.children).find(
        (c) => (c.localName || c.tagName).toLowerCase() === 'content'
      );
      const title = (labelTextEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const src = contentEl?.getAttribute('src') || '';
      if (title && src) {
        const resolved = resolveEpubRelativePath(ncxPath, src);
        const chapterIndex =
          spineIndexByPath.get(resolved.path) ??
          spineIndexByPath.get(resolved.path.toLowerCase()) ??
          -1;
        if (chapterIndex >= 0) {
          entries.push({
            id: `epub-toc-${counter++}`,
            title,
            level: Math.min(3, level),
            chapterIndex,
            fragmentId: resolved.fragment,
          });
        }
      }
      if (entries.length < 400) {
        walkNavPoints(child, level + 1);
      }
    }
  };

  walkNavPoints(navMap, 1);
  return entries;
}

/**
 * Parses an EPUB 2/3 ZIP archive buffer completely offline using `fflate`.
 */
export function parseEpubArchive(buffer: ArrayBuffer): ParsedEpubBook {
  const rawEntries = unzipSync(new Uint8Array(buffer));
  const files = new Map<string, Uint8Array>();
  const lowerLookup = new Map<string, string>();

  for (const [rawName, bytes] of Object.entries(rawEntries)) {
    const norm = normalizeZipPath(rawName);
    if (!norm) continue;
    files.set(norm, bytes);
    lowerLookup.set(norm.toLowerCase(), norm);
  }

  const getFileBytes = (archivePath: string): Uint8Array | undefined => {
    const norm = normalizeZipPath(archivePath);
    const direct = files.get(norm);
    if (direct) return direct;
    const matchedKey = lowerLookup.get(norm.toLowerCase());
    return matchedKey ? files.get(matchedKey) : undefined;
  };

  const getFileText = (archivePath: string): string | undefined => {
    const bytes = getFileBytes(archivePath);
    return bytes ? strFromU8(bytes) : undefined;
  };

  // 1. Locate OPF package path from META-INF/container.xml
  let opfPath = '';
  const containerXml = getFileText('META-INF/container.xml');
  if (containerXml) {
    const cDoc = parseXmlOrHtml(containerXml);
    const rootfile = findFirstByLocalName(cDoc, 'rootfile');
    const fullPath = rootfile?.getAttribute('full-path');
    if (fullPath) opfPath = normalizeZipPath(fullPath);
  }
  if (!opfPath) {
    for (const key of files.keys()) {
      if (key.toLowerCase().endsWith('.opf')) {
        opfPath = key;
        break;
      }
    }
  }
  if (!opfPath) {
    throw new Error('Invalid EPUB: missing OPF package descriptor.');
  }

  const opfText = getFileText(opfPath);
  if (!opfText) {
    throw new Error('Invalid EPUB: unable to read OPF package file.');
  }
  const opfDoc = parseXmlOrHtml(opfText);
  const opfDir = dirname(opfPath);

  // 2. Metadata
  const metadataEl = findFirstByLocalName(opfDoc, 'metadata');
  const titleEl = metadataEl ? findFirstByLocalName(metadataEl, 'title') : null;
  const creatorEl = metadataEl ? findFirstByLocalName(metadataEl, 'creator') : null;
  const langEl = metadataEl ? findFirstByLocalName(metadataEl, 'language') : null;

  const title = (titleEl?.textContent || '').replace(/\s+/g, ' ').trim() || 'Untitled EPUB';
  const author = (creatorEl?.textContent || '').replace(/\s+/g, ' ').trim() || undefined;
  const language = (langEl?.textContent || '').trim() || undefined;

  // 3. Manifest
  interface ManifestEntry {
    id: string;
    href: string;
    mediaType: string;
    properties: string;
  }
  const manifestById = new Map<string, ManifestEntry>();
  const manifestItems = findAllByLocalName(opfDoc, 'item');
  let navHref: string | undefined;
  let ncxHref: string | undefined;
  let coverHref: string | undefined;
  let coverMime: string | undefined;

  for (const el of manifestItems) {
    const id = el.getAttribute('id') || '';
    const rawHref = el.getAttribute('href') || '';
    if (!id || !rawHref) continue;
    const resolved = resolveEpubRelativePath(opfPath, rawHref).path;
    const mediaType = el.getAttribute('media-type') || guessMimeFromPath(resolved);
    const properties = el.getAttribute('properties') || '';
    const entry: ManifestEntry = { id, href: resolved, mediaType, properties };
    manifestById.set(id, entry);

    const propTokens = properties.toLowerCase().split(/\s+/);
    if (propTokens.includes('nav')) navHref = resolved;
    if (propTokens.includes('cover-image')) {
      coverHref = resolved;
      coverMime = mediaType;
    }
    if (mediaType === 'application/x-dtbncx+xml') ncxHref = resolved;
  }

  // EPUB 2 cover meta lookup
  if (!coverHref && metadataEl) {
    const metas = findAllByLocalName(metadataEl, 'meta');
    for (const meta of metas) {
      if ((meta.getAttribute('name') || '').toLowerCase() === 'cover') {
        const coverId = meta.getAttribute('content') || '';
        const item = manifestById.get(coverId);
        if (item && item.mediaType.startsWith('image/')) {
          coverHref = item.href;
          coverMime = item.mediaType;
          break;
        }
      }
    }
  }
  if (!coverHref) {
    for (const entry of manifestById.values()) {
      if (
        entry.mediaType.startsWith('image/') &&
        (entry.id.toLowerCase().includes('cover') || entry.href.toLowerCase().includes('cover'))
      ) {
        coverHref = entry.href;
        coverMime = entry.mediaType;
        break;
      }
    }
  }

  let coverBlob: Blob | undefined;
  if (coverHref) {
    const coverBytes = getFileBytes(coverHref);
    if (coverBytes) {
      coverBlob = new Blob([coverBytes as BlobPart], {
        type: coverMime || guessMimeFromPath(coverHref, 'image/jpeg'),
      });
    }
  }

  // 4. Spine
  const spineEl = findFirstByLocalName(opfDoc, 'spine');
  const spineTocAttr = spineEl?.getAttribute('toc');
  if (!ncxHref && spineTocAttr) {
    ncxHref = manifestById.get(spineTocAttr)?.href;
  }

  const spine: EpubSpineItem[] = [];
  const spineIndexByPath = new Map<string, number>();
  const itemRefs = spineEl ? findAllByLocalName(spineEl, 'itemref') : [];
  for (const ref of itemRefs) {
    const idref = ref.getAttribute('idref') || '';
    const entry = manifestById.get(idref);
    if (!entry) continue;
    const isDoc =
      entry.mediaType.includes('html') ||
      entry.mediaType.includes('xml') ||
      /\.(xhtml|html|htm)$/i.test(entry.href);
    if (!isDoc) continue;
    const idx = spine.length;
    spine.push({
      index: idx,
      id: entry.id,
      href: entry.href,
      mediaType: entry.mediaType,
    });
    spineIndexByPath.set(entry.href, idx);
    spineIndexByPath.set(entry.href.toLowerCase(), idx);
  }

  if (spine.length === 0) {
    throw new Error('EPUB has no readable spine chapters.');
  }

  // 5. Table of Contents
  let toc: EpubTocEntry[] = [];
  if (navHref) {
    const navText = getFileText(navHref);
    if (navText) {
      toc = parseNavXhtmlToc(navText, navHref, spineIndexByPath);
    }
  }
  if (toc.length === 0 && ncxHref) {
    const ncxText = getFileText(ncxHref);
    if (ncxText) {
      toc = parseNcxToc(ncxText, ncxHref, spineIndexByPath);
    }
  }

  // Populate chapter titles from TOC or document headings
  const titleByChapter = new Map<number, string>();
  for (const t of toc) {
    if (!titleByChapter.has(t.chapterIndex)) {
      titleByChapter.set(t.chapterIndex, t.title);
    }
  }
  for (const ch of spine) {
    let chTitle = titleByChapter.get(ch.index);
    if (!chTitle) {
      const raw = getFileText(ch.href);
      if (raw) {
        const doc = parseChapterDoc(raw);
        const heading =
          findFirstByLocalName(doc, 'h1') ||
          findFirstByLocalName(doc, 'h2') ||
          findFirstByLocalName(doc, 'title');
        const text = (heading?.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) chTitle = text;
      }
    }
    ch.title = chTitle || `Chapter ${ch.index + 1}`;
  }

  if (toc.length === 0) {
    toc = spine.map((ch) => ({
      id: `epub-ch-${ch.index}`,
      title: ch.title || `Chapter ${ch.index + 1}`,
      level: 1,
      chapterIndex: ch.index,
    }));
  }

  // Asset Blob URL cache + plain-text cache
  const assetUrlCache = new Map<string, string>();
  const plainTextCache = new Map<number, string>();

  const getAssetObjectUrl = (archivePath: string, mimeHint?: string): string | null => {
    const norm = normalizeZipPath(archivePath);
    const existing = assetUrlCache.get(norm);
    if (existing) return existing;
    const bytes = getFileBytes(norm);
    if (!bytes) return null;
    const mime = mimeHint || guessMimeFromPath(norm);
    const blob = new Blob([bytes as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    assetUrlCache.set(norm, url);
    return url;
  };

  const getChapterPlainText = (chapterIndex: number): string => {
    const cached = plainTextCache.get(chapterIndex);
    if (cached !== undefined) return cached;
    const ch = spine[chapterIndex];
    if (!ch) return '';
    const raw = getFileText(ch.href) || '';
    const txt = stripXmlAndHtmlToText(raw);
    plainTextCache.set(chapterIndex, txt);
    return txt;
  };

  const dispose = () => {
    for (const url of assetUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    assetUrlCache.clear();
    plainTextCache.clear();
  };

  return {
    title,
    author,
    language,
    opfDir,
    spine,
    toc,
    coverBlob,
    getFileBytes,
    getFileText,
    getChapterPlainText,
    getAssetObjectUrl,
    dispose,
  };
}

function sanitizeAndRewritePublisherCss(
  cssText: string,
  cssArchivePath: string,
  book: ParsedEpubBook
): string {
  // Strip @import or dangerous expression() and resolve relative url(...) into offline blob URLs
  const noImports = cssText.replace(/@import[^;]*;/gi, '');
  return noImports.replace(/url\(([^)]+)\)/gi, (full, rawInner: string) => {
    const trimmed = rawInner.trim().replace(/^['"]|['"]$/g, '');
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('http') || trimmed.startsWith('#')) {
      return full;
    }
    const resolved = resolveEpubRelativePath(cssArchivePath, trimmed);
    const blobUrl = book.getAssetObjectUrl(resolved.path);
    return blobUrl ? `url("${blobUrl}")` : full;
  });
}

export interface RenderedEpubChapter {
  html: string;
  publisherCss: string;
  themeCss: string;
  chapterTitle: string;
  plainText: string;
}

/**
 * Renders a single EPUB spine chapter safely, resolving internal images/SVG/links
 * completely offline and applying Inkly's text highlights and paper themes.
 */
export function renderEpubChapter(
  book: ParsedEpubBook,
  chapterIndex: number,
  opts: HtmlStyleOptions,
  highlightNotes: Note[] = [],
  includePublisherStyles = false
): RenderedEpubChapter {
  const ch = book.spine[chapterIndex] ?? book.spine[0];
  const rawXhtml = book.getFileText(ch.href) || '';
  const parsedDoc = parseChapterDoc(rawXhtml);

  const spineIndexByPath = new Map<string, number>();
  for (const s of book.spine) {
    spineIndexByPath.set(s.href, s.index);
    spineIndexByPath.set(s.href.toLowerCase(), s.index);
  }

  // Optional publisher stylesheets
  let publisherCss = '';
  if (includePublisherStyles) {
    const linkEls = findAllByLocalName(parsedDoc, 'link');
    for (const link of linkEls) {
      const rel = (link.getAttribute('rel') || '').toLowerCase();
      const href = link.getAttribute('href') || '';
      if (rel.includes('stylesheet') && href) {
        const resolved = resolveEpubRelativePath(ch.href, href);
        const css = book.getFileText(resolved.path);
        if (css) {
          publisherCss += `\n${sanitizeAndRewritePublisherCss(css, resolved.path, book)}`;
        }
      }
    }
    const styleEls = findAllByLocalName(parsedDoc, 'style');
    for (const st of styleEls) {
      if (st.textContent) {
        publisherCss += `\n${sanitizeAndRewritePublisherCss(st.textContent, ch.href, book)}`;
      }
    }
  }

  // Rewrite internal links on parsedDoc before sanitization so DOMPurify never drops relative hrefs
  const preAnchors = findAllByLocalName(parsedDoc, 'a');
  for (const a of preAnchors) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href) continue;
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      continue;
    }
    if (href.startsWith('#')) {
      a.setAttribute('data-inkly-chapter', String(ch.index));
      a.setAttribute('data-inkly-fragment', href.slice(1));
      a.setAttribute('href', `#inkly-jump-${ch.index}`);
      continue;
    }
    const resolved = resolveEpubRelativePath(ch.href, href);
    const targetIdx =
      spineIndexByPath.get(resolved.path) ??
      spineIndexByPath.get(resolved.path.toLowerCase());
    if (targetIdx !== undefined) {
      a.setAttribute('data-inkly-chapter', String(targetIdx));
      if (resolved.fragment) a.setAttribute('data-inkly-fragment', resolved.fragment);
      a.setAttribute('href', `#inkly-jump-${targetIdx}`);
    }
  }

  const bodyEl = findFirstByLocalName(parsedDoc, 'body') || parsedDoc.body || parsedDoc.documentElement;
  const rawBodyHtml = bodyEl ? bodyEl.innerHTML : rawXhtml;

  const cleanHtml = DOMPurify.sanitize(rawBodyHtml, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
    ADD_ATTR: ['data-inkly-chapter', 'data-inkly-fragment', 'target', 'xlink:href'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|data|blob):|[^a-z]|[a-z0-9+.-]+(?:[^a-z0-9+.-:]|$))/i,
  });

  const workDoc = new DOMParser().parseFromString(`<div id="inkly-epub-root">${cleanHtml}</div>`, 'text/html');
  const root = workDoc.getElementById('inkly-epub-root') ?? workDoc.body;

  // Resolve images & SVG <image> tags offline
  const imgs = root.querySelectorAll('img, source');
  for (const img of Array.from(imgs)) {
    const src = img.getAttribute('src');
    if (src && !src.startsWith('data:') && !src.startsWith('blob:') && !src.startsWith('http')) {
      const resolved = resolveEpubRelativePath(ch.href, src);
      const url = book.getAssetObjectUrl(resolved.path);
      if (url) img.setAttribute('src', url);
    }
  }
  const svgImages = root.querySelectorAll('image');
  for (const simg of Array.from(svgImages)) {
    const href = simg.getAttribute('href') || simg.getAttribute('xlink:href');
    if (href && !href.startsWith('data:') && !href.startsWith('blob:') && !href.startsWith('http')) {
      const resolved = resolveEpubRelativePath(ch.href, href);
      const url = book.getAssetObjectUrl(resolved.path);
      if (url) {
        simg.setAttribute('href', url);
        if (simg.hasAttribute('xlink:href')) simg.setAttribute('xlink:href', url);
      }
    }
  }

  // Apply text highlights for this chapter
  const chapterNotes = highlightNotes.filter(
    (n) => n.anchorType === 'text' && (n.anchorMeta?.chapterIndex ?? 0) === ch.index
  );
  if (chapterNotes.length > 0) {
    applyHighlightsToElement(root, chapterNotes);
  }

  return {
    html: root.innerHTML,
    publisherCss,
    themeCss: buildThemeStyleCss(opts),
    chapterTitle: ch.title || `Chapter ${ch.index + 1}`,
    plainText: root.textContent || '',
  };
}

export async function searchEpubBook(
  book: ParsedEpubBook,
  query: string,
  signal?: AbortSignal
): Promise<EpubSearchMatch[]> {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];

  const matches: EpubSearchMatch[] = [];
  for (let i = 0; i < book.spine.length; i++) {
    if (signal?.aborted) break;
    const text = book.getChapterPlainText(i);
    const lower = text.toLowerCase();
    let from = 0;
    let countInChapter = 0;
    while (from < lower.length && countInChapter < 4) {
      const idx = lower.indexOf(needle, from);
      if (idx === -1) break;
      const start = Math.max(0, idx - 34);
      const end = Math.min(text.length, idx + needle.length + 46);
      matches.push({
        chapterIndex: i,
        chapterTitle: book.spine[i].title || `Chapter ${i + 1}`,
        snippet: `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`,
        matchIndex: matches.length,
      });
      countInChapter++;
      from = idx + needle.length;
      if (matches.length >= 60) return matches;
    }
    if (i % 4 === 3) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return matches;
}
