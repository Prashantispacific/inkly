import {
  db,
  DEFAULT_READER_STATE,
  type CapturedPage,
  type LibraryItem,
  type Note,
} from '../db/schema';
import { saveBinaryFile, readBinaryBlob, requestPersistentStorage } from './storageService';
import {
  SAMPLE_HTML_CONTENT,
  SAMPLE_MARKDOWN_CONTENT,
  buildSampleAudioBlob,
  buildSampleBookCaptureBlobs,
  buildSamplePdfBlob,
} from '../utils/sampleAssets';

const SEED_KEY = 'inkly_seeded_v3';

async function checkItemAndBlob(id: string): Promise<{ existing?: LibraryItem; needsBinary: boolean }> {
  const existing = await db.items.get(id);
  if (!existing) return { existing: undefined, needsBinary: true };
  if (existing.type === 'yt') return { existing, needsBinary: false };
  const blob = await readBinaryBlob(existing.fileUriOrUrl);
  return { existing, needsBinary: !blob };
}

export async function ensureSeededLibrary(): Promise<void> {
  await requestPersistentStorage();

  const deewarStatus = await checkItemAndBlob('sample_pdf_deewar');
  const capStatus = await checkItemAndBlob('sample_book_darshan');
  const mdStatus = await checkItemAndBlob('sample_md_shukla_journal');
  const htmlStatus = await checkItemAndBlob('sample_html_silence');
  const guideStatus = await checkItemAndBlob('sample_pdf_guide');
  const audioStatus = await checkItemAndBlob('sample_audio_ambient');
  const ytStatus = await checkItemAndBlob('sample_yt_shukla');

  if (
    localStorage.getItem(SEED_KEY) &&
    !deewarStatus.needsBinary &&
    !capStatus.needsBinary &&
    !mdStatus.needsBinary &&
    !htmlStatus.needsBinary &&
    !guideStatus.needsBinary &&
    !audioStatus.needsBinary &&
    !ytStatus.needsBinary
  ) {
    return;
  }

  const now = Date.now();
  const itemsToPut: LibraryItem[] = [];
  const notesToPut: Note[] = [];

  // 1. Real Uploaded Novel PDF: Deewar Mein Ek Khidki Rahti Thi (149 pages)
  const deewarId = 'sample_pdf_deewar';
  if (deewarStatus.needsBinary) {
    try {
      const res = await fetch('/samples/deewar-me-ek-khidki-rahti-thi.pdf');
      if (res.ok) {
        const pdfBlob = await res.blob();
        const pdfUri = await saveBinaryFile(
          deewarId,
          'file_pdf_deewar',
          pdfBlob,
          'application/pdf'
        );
        itemsToPut.push(
          deewarStatus.existing
            ? { ...deewarStatus.existing, fileUriOrUrl: pdfUri, fileSize: pdfBlob.size }
            : {
                id: deewarId,
                title: 'दीवार में एक खिड़की रहती थी (Deewar Mein Ek Khidki Rahti Thi)',
                author: 'विनोदकुमार शुक्ल (Vinod Kumar Shukla)',
                type: 'pdf',
                fileUriOrUrl: pdfUri,
                mimeType: 'application/pdf',
                fileSize: pdfBlob.size,
                tags: ['Hindi Lit', 'Fiction', 'Sahitya Akademi'],
                isScanned: false,
                totalUnits: 149,
                progress: 7 / 149,
                lastUnit: 7,
                createdAt: now - 400000,
                lastOpenedAt: now - 20000,
              }
        );

        if (!deewarStatus.existing) {
          await db.readerStates.put({
            ...DEFAULT_READER_STATE,
            itemId: deewarId,
            epaperMode: 'canvas',
            epaperFilter: true,
            fitMode: 'width',
            canvasZoom: 1.0,
            autoCrop: true,
            contrast: 1.35,
          });

          notesToPut.push(
            {
              id: 'deewar_note_p5',
              itemId: deewarId,
              kind: 'note',
              anchorType: 'page',
              anchorValue: 5,
              anchorMeta: { page: 5 },
              contextLabel: 'p. 5',
              content:
                'Opening epigraph poem (*"उपन्यास में पहले एक कविता रहती थी"*): sets the quiet magical-realist tone of a lone star stepping out of the sky.',
              createdAt: now - 160000,
              updatedAt: now - 160000,
            },
            {
              id: 'deewar_pin_p7',
              itemId: deewarId,
              kind: 'note',
              anchorType: 'pin',
              anchorValue: '0.38,0.22',
              anchorMeta: { page: 7, x: 0.38, y: 0.22 },
              contextLabel: 'Pin · p. 7',
              content:
                '**"हाथी आगे-आगे निकलता जाता था..."** — Raghuvar Prasad\'s morning walk behind the temple elephant; ordinary town routines made luminous.',
              createdAt: now - 140000,
              updatedAt: now - 140000,
            },
            {
              id: 'deewar_bm_p7',
              itemId: deewarId,
              kind: 'bookmark',
              anchorType: 'page',
              anchorValue: 7,
              anchorMeta: { page: 7 },
              contextLabel: 'p. 7',
              content: 'Chapter 1 opening — Sunrise in the east; Raghuvar Prasad\'s household.',
              createdAt: now - 130000,
              updatedAt: now - 130000,
            },
            {
              id: 'deewar_note_p8',
              itemId: deewarId,
              kind: 'note',
              anchorType: 'page',
              anchorValue: 8,
              anchorMeta: { page: 8 },
              contextLabel: 'p. 8',
              content:
                'Notice Shukla\'s deadpan sentence rhythm in the morning dialogue — short, literal lines with lingering emotional resonance.',
              createdAt: now - 120000,
              updatedAt: now - 120000,
            }
          );
        }
      }
    } catch {
      // Non-fatal if offline before static sample is cached
    }
  }

  // 2. Physical Book Capture sample (2 E-Paper pages)
  const capId = 'sample_book_darshan';
  if (capStatus.needsBinary) {
    const capPages = await buildSampleBookCaptureBlobs();
    if (capPages.length > 0) {
      const capRows: CapturedPage[] = [];
      let totalBytes = 0;
      for (let i = 0; i < capPages.length; i++) {
        const p = capPages[i];
        totalBytes += p.blob.size;
        const uri = await saveBinaryFile(capId, `cap_page_${i + 1}`, p.blob, 'image/webp');
        capRows.push({
          id: `cap_darshan_${i + 1}`,
          itemId: capId,
          orderIndex: i + 1,
          printedPageLabel: p.label,
          imageUri: uri,
          width: p.width,
          height: p.height,
          createdAt: now - 350000 + i,
        });
      }
      await db.capturedPages.bulkPut(capRows);
      if (!capStatus.existing) {
        await db.readerStates.put({
          ...DEFAULT_READER_STATE,
          itemId: capId,
          epaperFilter: true,
          fitMode: 'width',
          canvasZoom: 1.0,
          contrast: 1.45,
          autoCrop: false,
        });
        notesToPut.push({
          id: 'darshan_pin_p1',
          itemId: capId,
          kind: 'note',
          anchorType: 'pin',
          anchorValue: '0.48,0.44',
          anchorMeta: { page: 1, x: 0.48, y: 0.44 },
          contextLabel: 'Pin · p. 1',
          content:
            'Self-luminosity metaphor: awareness illuminates both the object and itself (*pratyaksha* as ground of *anumana*).',
          createdAt: now - 85000,
          updatedAt: now - 85000,
        });
      }

      itemsToPut.push(
        capStatus.existing
          ? { ...capStatus.existing, fileUriOrUrl: capRows[0].imageUri, fileSize: totalBytes }
          : {
              id: capId,
              title: 'Bhartiya Darshan — Ch. 4 (Book Capture)',
              author: 'Camera Scan Sample',
              type: 'book-capture',
              fileUriOrUrl: capRows[0].imageUri,
              fileSize: totalBytes,
              tags: ['Philosophy', 'Hindi Lit'],
              isScanned: true,
              totalUnits: capRows.length,
              progress: 0.5,
              lastUnit: 1,
              createdAt: now - 340000,
              lastOpenedAt: now - 90000,
            }
      );
    }
  }

  // 3. Markdown Reading Journal
  const mdId = 'sample_md_shukla_journal';
  if (mdStatus.needsBinary) {
    const mdBlob = new Blob([SAMPLE_MARKDOWN_CONTENT], { type: 'text/markdown' });
    const mdUri = await saveBinaryFile(mdId, 'file_md_journal', mdBlob, 'text/markdown');
    itemsToPut.push(
      mdStatus.existing
        ? { ...mdStatus.existing, fileUriOrUrl: mdUri, fileSize: mdBlob.size }
        : {
            id: mdId,
            title: 'Reading Journal: Magical Realism in Hindi Fiction',
            author: 'Personal Notes',
            type: 'md',
            fileUriOrUrl: mdUri,
            mimeType: 'text/markdown',
            fileSize: mdBlob.size,
            tags: ['Hindi Lit', 'Essays'],
            totalUnits: 1,
            progress: 0.35,
            lastUnit: 1,
            createdAt: now - 280000,
            lastOpenedAt: now - 110000,
          }
    );
    if (!mdStatus.existing) {
      notesToPut.push({
        id: 'journal_hl_1',
        itemId: mdId,
        kind: 'highlight',
        anchorType: 'text',
        anchorValue: 'transforms ordinary small-town domestic life into quiet wonder without theatricality.',
        anchorMeta: {
          quote: 'transforms ordinary small-town domestic life into quiet wonder without theatricality.',
          occurrenceIndex: 0,
        },
        contextLabel: '“transforms ordinary small-town…”',
        content: 'Key contrast with Latin American magical realism — Shukla keeps wonder hushed and domestic.',
        createdAt: now - 75000,
        updatedAt: now - 75000,
      });
    }
  }

  // 4. Sandboxed HTML Monograph
  const htmlId = 'sample_html_silence';
  if (htmlStatus.needsBinary) {
    const htmlBlob = new Blob([SAMPLE_HTML_CONTENT], { type: 'text/html' });
    const htmlUri = await saveBinaryFile(htmlId, 'file_html_silence', htmlBlob, 'text/html');
    itemsToPut.push(
      htmlStatus.existing
        ? { ...htmlStatus.existing, fileUriOrUrl: htmlUri, fileSize: htmlBlob.size }
        : {
            id: htmlId,
            title: 'Letters on Paper & Silence',
            author: 'A. Sen',
            type: 'html',
            fileUriOrUrl: htmlUri,
            mimeType: 'text/html',
            fileSize: htmlBlob.size,
            tags: ['Typography', 'Essays'],
            totalUnits: 1,
            progress: 0,
            lastUnit: 1,
            createdAt: now - 240000,
            lastOpenedAt: now - 220000,
          }
    );
  }

  // 5. Fallback compact PDF Guide
  const guideId = 'sample_pdf_guide';
  if (guideStatus.needsBinary) {
    const pdfBlob = buildSamplePdfBlob();
    const pdfUri = await saveBinaryFile(guideId, 'file_pdf_guide', pdfBlob, 'application/pdf');
    itemsToPut.push(
      guideStatus.existing
        ? { ...guideStatus.existing, fileUriOrUrl: pdfUri, fileSize: pdfBlob.size }
        : {
            id: guideId,
            title: 'Inkly Field Guide',
            author: 'Inkly Press',
            type: 'pdf',
            fileUriOrUrl: pdfUri,
            mimeType: 'application/pdf',
            fileSize: pdfBlob.size,
            tags: ['Guides'],
            isScanned: false,
            totalUnits: 2,
            progress: 0.5,
            lastUnit: 1,
            createdAt: now - 320000,
            lastOpenedAt: now - 260000,
          }
    );
  }

  // 6. Local Audio Ambience with timestamp note
  const audioId = 'sample_audio_ambient';
  if (audioStatus.needsBinary) {
    const audioBlob = buildSampleAudioBlob();
    const audioUri = await saveBinaryFile(audioId, 'file_audio_ambient', audioBlob, 'audio/wav');
    itemsToPut.push(
      audioStatus.existing
        ? { ...audioStatus.existing, fileUriOrUrl: audioUri, fileSize: audioBlob.size }
        : {
            id: audioId,
            title: 'Evening Study Ambience (Sample Audio)',
            author: 'Local Recording',
            type: 'audio',
            fileUriOrUrl: audioUri,
            mimeType: 'audio/wav',
            fileSize: audioBlob.size,
            tags: ['Focus', 'Audio'],
            totalUnits: 24,
            progress: 0.33,
            lastUnit: 8,
            createdAt: now - 200000,
            lastOpenedAt: now - 250000,
          }
    );
    if (!audioStatus.existing) {
      notesToPut.push({
        id: 'audio_ts_8',
        itemId: audioId,
        kind: 'note',
        anchorType: 'timestamp',
        anchorValue: 8,
        anchorMeta: { startTime: 8 },
        contextLabel: '00:08',
        content: 'Harmonic shift — ideal background loop while reading *Deewar Mein Ek Khidki Rahti Thi*.',
        createdAt: now - 65000,
        updatedAt: now - 65000,
      });
    }
  }

  // 7. YouTube Lecture item with -15s timestamp note
  const ytId = 'sample_yt_shukla';
  if (!ytStatus.existing) {
    itemsToPut.push({
      id: ytId,
      title: 'Vinod Kumar Shukla — Literary Conversation (YouTube)',
      author: 'Sahitya & Poetry Archive',
      type: 'yt',
      fileUriOrUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      tags: ['Hindi Lit', 'Lectures'],
      progress: 0,
      lastUnit: 0,
      createdAt: now - 180000,
      lastOpenedAt: now - 280000,
    });
    notesToPut.push({
      id: 'yt_ts_15',
      itemId: ytId,
      kind: 'note',
      anchorType: 'timestamp',
      anchorValue: 15,
      anchorMeta: { startTime: 15 },
      contextLabel: '00:15',
      content: 'Timestamp anchor test — tapping `00:15` jumps the embedded player straight to this second.',
      createdAt: now - 60000,
      updatedAt: now - 60000,
    });
  }

  if (itemsToPut.length > 0 || notesToPut.length > 0) {
    await db.transaction('rw', [db.items, db.notes], async () => {
      if (itemsToPut.length > 0) await db.items.bulkPut(itemsToPut);
      if (notesToPut.length > 0) await db.notes.bulkPut(notesToPut);
    });
  }

  localStorage.setItem(SEED_KEY, '1');
}
