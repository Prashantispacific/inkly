// Generates offline-ready starter assets (Markdown, HTML, simulated physical book
// capture pages, fallback PDF, and ambient WAV audio) so Inkly is immediately rich to test.

export const SAMPLE_MARKDOWN_CONTENT = `# Reading Journal: Magical Realism in Vinod Kumar Shukla

> "उपन्यास में पहले एक कविता रहती थी — अनगिन से निकलकर एक तारा था।"

Vinod Kumar Shukla's *दीवार में एक खिड़की रहती थी (Deewar Mein Ek Khidki Rahti Thi)* transforms ordinary small-town domestic life into quiet wonder without theatricality.

## Recurring Motifs to Track

1. **The Window in the Wall:** A threshold between Raghuvar Prasad's modest room and an unexpected sunlit meadow.
2. **Deadpan Cadence:** Everyday repetitions ("सुबह की सैर", the temple elephant walking ahead) build rhythm rather than plot tension.
3. **Material Economy:** A cycle, a small lantern, salt, and silence carry emotional weight.

---

## Anchoring Practice

Select any sentence in this journal to attach a permanent **Highlight Note**, or open *दीवार में एक खिड़की रहती थी* from the shelf to inspect spatial \`(x%, y%)\` pin notes directly on pages 5, 7, and 8.
`;

export const SAMPLE_HTML_CONTENT = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Letters on Paper &amp; Silence</title>
</head>
<body>
  <article>
    <h1>Letters on Paper &amp; Silence</h1>
    <p><em>An HTML monograph rendered inside a strict zero-script sandbox.</em></p>
    <hr />
    <h2>I. Margin Space</h2>
    <p>Generous margins are not wasted paper; they are the breathing room of thought. Early Renaissance printers measured proportion carefully so the reader's thumb could rest without obscuring a single glyph.</p>
    <blockquote>A quiet page invites a quiet mind. When chrome disappears, only syntax and cadence remain.</blockquote>
    <h2>II. Isolation Without Fragility</h2>
    <p>Saved web articles often arrive wrapped in tracking scripts, popups, and shifting layouts. Inkly renders local HTML documents inside a <code>sandbox="allow-same-origin"</code> frame with JavaScript stripped out, applying your chosen paper tone, typeface, and column measure automatically.</p>
    <p>Try opening the Reader Settings sheet to switch between <strong>E-Paper</strong>, <strong>Sepia</strong>, and <strong>OLED Night</strong> themes, or highlight a passage above to save an anchored note.</p>
  </article>
</body>
</html>
`;

function escapePdfString(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildSamplePdfBlob(): Blob {
  const pagesText: string[][] = [
    [
      'INKLY FIELD GUIDE — CHAPTER I',
      'On Local-First Libraries & E-Paper Calm',
      '',
      'A personal library should outlive platforms and subscriptions.',
      'When your books, scanned volumes, lectures, and margin notes',
      'live locally on your own device, every reading session starts',
      'instantly—without accounts, feeds, or sync anxiety.',
    ],
    [
      'INKLY FIELD GUIDE — CHAPTER II',
      'Dual-Mode PDF & Scanned Book Restoration',
      '',
      'Many classic volumes—such as Premchand\'s Godan or archival',
      'philosophy monographs—exist only as uneven greyscale scans.',
      'Inkly\'s adaptive thresholding snaps grey paper shadows to',
      'warm #F4F1EA matte paper and restores crisp #222222 ink.',
    ],
  ];

  const objects: string[] = [];
  const offsets: number[] = [];

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const pageIds = pagesText.map((_, idx) => 4 + idx * 2);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pagesText.length} >>\nendobj\n`
  );
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  pagesText.forEach((lines, idx) => {
    const pageObjId = 4 + idx * 2;
    const contentObjId = pageObjId + 1;
    const streamLines: string[] = ['BT', '/F1 13 Tf', '72 720 Td', '20 TL'];
    lines.forEach((line, lineIdx) => {
      if (lineIdx === 0) {
        streamLines.push('/F1 11 Tf');
        streamLines.push(`(${escapePdfString(line)}) Tj T*`);
        streamLines.push('/F1 18 Tf');
      } else if (lineIdx === 1) {
        streamLines.push(`(${escapePdfString(line)}) Tj T*`);
        streamLines.push('/F1 13 Tf');
      } else {
        streamLines.push(`(${escapePdfString(line)}) Tj T*`);
      }
    });
    streamLines.push('ET');
    const stream = streamLines.join('\n');
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  });

  let pdf = '%PDF-1.4\n';
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}

/**
 * Generates 2 realistic simulated physical book capture page Blobs (with uneven
 * warm paper shadow and serif typography) to test E-Paper Book Capture reading.
 */
export async function buildSampleBookCaptureBlobs(): Promise<
  Array<{ blob: Blob; width: number; height: number; label: string }>
> {
  const pages = [
    {
      label: 'p. 42',
      heading: 'CHAPTER IV · NYAYA & PERCEPTION',
      lines: [
        'In classical Indian epistemology, pratyaksha',
        '(direct perception) stands as the primary pramana,',
        'the ground upon which inference (anumana) rests.',
        '',
        'A lamp does not require another lamp to reveal',
        'itself; likewise, awareness illuminates both the',
        'jar upon the table and its own quiet presence.',
        '',
        'Long-press anywhere on this captured page to drop',
        'a spatial (x%, y%) pin note, or toggle Auto-Crop.',
      ],
    },
    {
      label: 'p. 43',
      heading: 'NOTES ON PRAMANA & DOUBT',
      lines: [
        'Skepticism (samsaya) arises not from total darkness,',
        'but from seeing shared features without discerning',
        'the particular mark that distinguishes rope from snake.',
        '',
        'Thus inquiry begins in concrete observation, moves',
        'through disciplined dialogue (vada), and settles in',
        'clarity—an unhurried discipline suited to ink.',
      ],
    },
  ];

  const results: Array<{ blob: Blob; width: number; height: number; label: string }> = [];

  for (const p of pages) {
    const w = 900;
    const h = 1240;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    // Slight warm paper gradient simulating natural desk lighting near book spine
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#D4CCB9');
    grad.addColorStop(0.14, '#EDE7D9');
    grad.addColorStop(0.85, '#F2EDE2');
    grad.addColorStop(1, '#DDD6C7');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#2A2622';
    ctx.font = '600 20px Georgia, serif';
    ctx.fillText(p.heading, 110, 145);

    ctx.fillStyle = '#6B655D';
    ctx.font = '18px monospace';
    ctx.fillText(p.label, w - 170, 145);

    ctx.fillStyle = '#24201C';
    ctx.font = '29px Georgia, serif';
    let y = 240;
    for (const line of p.lines) {
      if (line) {
        ctx.fillText(line, 110, y);
      }
      y += 56;
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture encode failed'))), 'image/webp', 0.88);
    });
    results.push({ blob, width: w, height: h, label: p.label });
  }

  return results;
}

export function buildSampleAudioBlob(): Blob {
  const sampleRate = 16000;
  const durationSec = 24;
  const numSamples = sampleRate * durationSec;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const chords = [220, 277.18, 329.63, 440];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.min(1, t / 0.8) * Math.min(1, (durationSec - t) / 1.2);
    const pulse = 0.55 + 0.45 * Math.sin((Math.PI * t) / 3);
    const freq = chords[Math.floor(t / 6) % chords.length];
    const sample =
      (Math.sin(2 * Math.PI * freq * t) * 0.45 +
        Math.sin(2 * Math.PI * (freq * 1.5) * t) * 0.2) *
      envelope *
      pulse *
      0.22;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
