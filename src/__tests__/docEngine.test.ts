import { describe, expect, it } from 'vitest';
import type { Note } from '../db/schema';
import {
  buildInteractiveHtmlDoc,
  buildSandboxedHtmlDoc,
  buildTextSelectionAnchorMeta,
  renderSafeMarkdown,
  searchTextContent,
} from '../engines/docEngine';

function makeTextNote(
  id: string,
  quote: string,
  extra?: Partial<Note['anchorMeta']>
): Note {
  return {
    id,
    itemId: 'doc_1',
    kind: 'highlight',
    anchorType: 'text',
    anchorValue: quote,
    anchorMeta: { quote, ...extra },
    contextLabel: quote.slice(0, 16),
    content: `Comment on ${id}`,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('Markdown & Sandboxed HTML Engine', () => {
  it('renders multiple highlights inside the same paragraph and across inline tags', () => {
    const md = `# Title\n\nOrdinary *small-town* life and quiet wonder without theatricality.`;
    const notes: Note[] = [
      makeTextNote('n1', 'Ordinary small-town life'),
      makeTextNote('n2', 'quiet wonder without theatricality'),
    ];
    const { html, toc } = renderSafeMarkdown(md, notes);
    expect(toc).toHaveLength(1);
    expect(toc[0].title).toBe('Title');

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const marks = doc.querySelectorAll('mark.inkly-highlight');
    expect(marks.length).toBeGreaterThanOrEqual(3); // n1 spans text + <em> + text, n2 is 1 mark
    expect(doc.querySelectorAll('mark[data-note-id="n1"]').length).toBeGreaterThanOrEqual(2);
    expect(doc.querySelectorAll('mark[data-note-id="n2"]').length).toBe(1);
  });

  it('disambiguates repeated occurrences using prefix/suffix and occurrenceIndex', () => {
    const text = 'Alpha beta gamma. Alpha beta delta.';
    const meta = buildTextSelectionAnchorMeta(text, 'Alpha beta');
    expect(meta.occurrenceIndex).toBe(0);

    const md = 'Alpha beta gamma. Alpha beta delta.';
    const note2 = makeTextNote('n_second', 'Alpha beta', {
      prefix: 'gamma. ',
      suffix: ' delta.',
      occurrenceIndex: 1,
    });
    const { html } = renderSafeMarkdown(md, [note2]);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const mark = doc.querySelector('mark[data-note-id="n_second"]');
    expect(mark?.textContent).toBe('Alpha beta');
    expect(mark?.nextSibling?.textContent).toContain('delta');
  });

  it('sanitizes dangerous tags/styles in HTML and injects highlights + TOC', () => {
    const untrusted = `
      <style>body { background: hotpink !important; }</style>
      <script>window.pwned = true;</script>
      <h1 onclick="alert(1)">Chapter One</h1>
      <p style="color:red">A <strong>quiet page</strong> invites a quiet mind.</p>
    `;
    const notes = [makeTextNote('h1', 'quiet page invites', { color: 'green' })];
    const { srcDoc, toc } = buildSandboxedHtmlDoc(
      untrusted,
      {
        theme: 'oled',
        fontFamily: 'serif',
        fontSize: 18,
        lineHeight: 1.6,
        columnWidthCh: 64,
        marginPx: 24,
      },
      notes
    );

    expect(srcDoc).not.toContain('window.pwned');
    expect(srcDoc).not.toContain('hotpink');
    expect(srcDoc).not.toContain('onclick=');
    expect(srcDoc).not.toContain('color:red');
    expect(srcDoc).toContain('id="inkly-theme-style"');
    expect(srcDoc).toContain('data-note-id="h1"');
    expect(srcDoc).toContain('data-hl-color="green"');
    expect(toc).toEqual([{ id: 'inkly-h-0', title: 'Chapter One', level: 1 }]);
  });

  it('searches document text cleanly', () => {
    const hits = searchTextContent('One two three four quiet mind quiet room.', 'quiet');
    expect(hits).toHaveLength(2);
    expect(hits[0].snippet).toContain('quiet mind');
  });

  it('preserves original scripts/styles and injects safe bridge in interactive HTML mode', () => {
    const raw = `<!DOCTYPE html><html><head><style>.box{color:teal}</style></head><body><div class="box">Hi</div><script>window.localStorage.setItem('k','v');</script></body></html>`;
    const interactive = buildInteractiveHtmlDoc(raw);
    expect(interactive).toContain('data-inkly-bridge="true"');
    expect(interactive).toContain('.box{color:teal}');
    expect(interactive).toContain("window.localStorage.setItem('k','v');");
    expect(interactive).toContain('name="viewport"');
  });
});
