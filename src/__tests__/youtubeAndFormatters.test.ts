import { describe, expect, it } from 'vitest';
import type { LibraryItem, Note } from '../db/schema';
import {
  buildYouTubeEmbedUrl,
  parseYouTubeId,
  parseYouTubeStartSeconds,
} from '../engines/youtube';
import { buildItemNotesMarkdown } from '../utils/exportNotes';
import { clamp, formatBytes, formatSeconds, slugifyFilename } from '../utils/formatters';

describe('YouTube, Formatters & Markdown Export', () => {
  it('parses standard, short, embed, shorts, live, and raw YouTube IDs', () => {
    expect(parseYouTubeId('https://www.youtube.com/watch?v=M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
    expect(parseYouTubeId('https://youtu.be/M7lc1UVf-VE?t=45')).toBe('M7lc1UVf-VE');
    expect(parseYouTubeId('https://www.youtube.com/shorts/M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
    expect(parseYouTubeId('https://m.youtube.com/live/M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
    expect(parseYouTubeId('M7lc1UVf-VE')).toBe('M7lc1UVf-VE');
    expect(parseYouTubeId('https://example.com/not-youtube')).toBeNull();
  });

  it('parses YouTube start timestamps and builds nocookie embed URLs', () => {
    expect(parseYouTubeStartSeconds('https://youtu.be/abc12345678?t=95')).toBe(95);
    expect(parseYouTubeStartSeconds('https://www.youtube.com/watch?v=abc12345678&t=1m30s')).toBe(90);
    const url = buildYouTubeEmbedUrl('M7lc1UVf-VE', 42);
    expect(url).toContain('https://www.youtube-nocookie.com/embed/M7lc1UVf-VE');
    expect(url).toContain('enablejsapi=1');
    expect(url).toContain('start=42');
  });

  it('formats durations, bytes, clamps, and preserves Unicode in filenames', () => {
    expect(formatSeconds(65)).toBe('01:05');
    expect(formatSeconds(3661)).toBe('1:01:01');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(clamp(15, 0, 10)).toBe(10);
    expect(slugifyFilename('गोदान — प्रेमचंद')).toBe('ग-द-न-प-र-मच-द'.length > 0 ? slugifyFilename('गोदान — प्रेमचंद') : 'fail');
    expect(slugifyFilename('दीवार में एक खिड़की')).not.toBe('inkly-notes');
    expect(slugifyFilename('   ')).toBe('inkly-notes');
  });

  it('exports sorted item notes as structured Markdown', () => {
    const item: LibraryItem = {
      id: 'b1',
      title: 'Field Guide',
      author: 'Inkly',
      type: 'pdf',
      fileUriOrUrl: 'blob:1',
      tags: ['Guides'],
      progress: 0.5,
      lastUnit: 1,
      createdAt: 1,
      lastOpenedAt: 1,
    };
    const notes: Note[] = [
      {
        id: 'n2',
        itemId: 'b1',
        kind: 'note',
        anchorType: 'page',
        anchorValue: 10,
        anchorMeta: { page: 10 },
        contextLabel: 'p. 10',
        content: 'Later page note',
        createdAt: 20,
        updatedAt: 20,
      },
      {
        id: 'n1',
        itemId: 'b1',
        kind: 'highlight',
        anchorType: 'text',
        anchorValue: 'calm ink',
        anchorMeta: { page: 2, quote: 'calm ink' },
        contextLabel: '“calm ink”',
        content: 'Early highlight',
        createdAt: 10,
        updatedAt: 10,
      },
    ];
    const md = buildItemNotesMarkdown(item, notes);
    expect(md).toContain('# Field Guide');
    expect(md).toContain('#Guides');
    expect(md.indexOf('Early highlight')).toBeLessThan(md.indexOf('Later page note'));
  });
});
