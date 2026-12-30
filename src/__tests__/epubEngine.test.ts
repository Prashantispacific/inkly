import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Note } from '../db/schema';
import { parseEpubArchive, renderEpubChapter, searchEpubBook } from '../engines/epubEngine';

function buildSyntheticEpub(): ArrayBuffer {
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

  const contentOpf = `<?xml version="1.0" encoding="utf-8"?>
<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Synthetic Monograph</dc:title>
    <dc:creator>Ada Lovelace</dc:creator>
    <dc:language>en</dc:language>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cover-img" href="images/cover.png" media-type="image/png" properties="cover-image"/>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`;

  const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<body>
  <nav epub:type="toc">
    <ol>
      <li><a href="text/ch1.xhtml">Chapter I: Analytical Engine</a></li>
      <li><a href="text/ch2.xhtml#sec2">Chapter II: Notes on Harmony</a></li>
    </ol>
  </nav>
</body>
</html>`;

  const ch1 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<body>
  <h1>Chapter I: Analytical Engine</h1>
  <img src="../images/cover.png" alt="Cover" />
  <p>The engine weaves algebraic patterns just as the Jacquard loom weaves flowers.</p>
  <p><a href="ch2.xhtml#sec2">Jump to Chapter II</a></p>
</body>
</html>`;

  const ch2 = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<body>
  <h1 id="sec2">Chapter II: Notes on Harmony</h1>
  <p>Imagination is the discovering faculty, pre-eminently.</p>
</body>
</html>`;

  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const zipped = zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(containerXml),
    'OEBPS/content.opf': strToU8(contentOpf),
    'OEBPS/nav.xhtml': strToU8(navXhtml),
    'OEBPS/images/cover.png': pngBytes,
    'OEBPS/text/ch1.xhtml': strToU8(ch1),
    'OEBPS/text/ch2.xhtml': strToU8(ch2),
  });
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
}

describe('EPUB Engine', () => {
  it('parses EPUB metadata, cover, spine chapters, and nested TOC offline', () => {
    const book = parseEpubArchive(buildSyntheticEpub());
    expect(book.title).toBe('Synthetic Monograph');
    expect(book.author).toBe('Ada Lovelace');
    expect(book.spine).toHaveLength(2);
    expect(book.coverBlob).toBeDefined();
    expect(book.toc).toHaveLength(2);
    expect(book.toc[0]).toMatchObject({ title: 'Chapter I: Analytical Engine', chapterIndex: 0 });
    expect(book.toc[1]).toMatchObject({
      title: 'Chapter II: Notes on Harmony',
      chapterIndex: 1,
      fragmentId: 'sec2',
    });
    book.dispose();
  });

  it('resolves internal images, rewrites chapter links, applies highlights, and searches across chapters', async () => {
    const book = parseEpubArchive(buildSyntheticEpub());
    const hl: Note = {
      id: 'hl_epub_1',
      itemId: 'item_epub',
      kind: 'highlight',
      anchorType: 'text',
      anchorValue: 'algebraic patterns',
      anchorMeta: {
        chapterIndex: 0,
        color: 'blue',
        quote: 'algebraic patterns',
      },
      contextLabel: 'algebraic patterns',
      content: '',
      createdAt: 1,
      updatedAt: 1,
    };

    const rendered = renderEpubChapter(
      book,
      0,
      {
        theme: 'kindle',
        fontFamily: 'serif',
        fontSize: 18,
        lineHeight: 1.6,
        columnWidthCh: 66,
        marginPx: 24,
      },
      [hl]
    );

    expect(rendered.html).toContain('blob:');
    expect(rendered.html).toContain('data-inkly-chapter="1"');
    expect(rendered.html).toContain('data-inkly-fragment="sec2"');
    expect(rendered.html).toContain('data-note-id="hl_epub_1"');
    expect(rendered.html).toContain('data-hl-color="blue"');

    const hits = await searchEpubBook(book, 'discovering faculty');
    expect(hits).toHaveLength(1);
    expect(hits[0].chapterIndex).toBe(1);
    expect(hits[0].snippet).toContain('discovering faculty');

    book.dispose();
  });
});
