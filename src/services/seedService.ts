import {
  db,
  DEFAULT_READER_STATE,
  getAppSetting,
  setAppSetting,
  type LibraryItem,
} from '../db/schema';
import {
  deleteItemCascade,
  readBinaryBlob,
  requestPersistentStorage,
  saveBinaryFile,
} from './storageService';

const SEED_VERSION = 6;
const LEGACY_SEED_KEY = 'inkly_seeded_v3';

const LEGACY_DUMMY_ITEM_IDS = [
  'sample_book_darshan',
  'sample_md_shukla_journal',
  'sample_html_silence',
  'sample_pdf_guide',
  'sample_audio_ambient',
  'sample_yt_shukla',
];

const LEGACY_DUMMY_NOTE_IDS = [
  'deewar_note_p5',
  'deewar_pin_p7',
  'deewar_bm_p7',
  'deewar_note_p8',
  'darshan_pin_p1',
  'journal_hl_1',
  'audio_ts_8',
  'yt_ts_15',
];

interface CuratedBookSpec {
  id: string;
  title: string;
  author: string;
  type: 'pdf' | 'html';
  url: string;
  mimeType: string;
  fileKey: string;
  tags: string[];
  totalUnits: number;
  readerDefaults?: Partial<typeof DEFAULT_READER_STATE>;
}

const CURATED_BOOKS: CuratedBookSpec[] = [
  {
    id: 'sample_pdf_deewar',
    title: 'दीवार में एक खिड़की रहती थी (Deewar Mein Ek Khidki Rahti Thi)',
    author: 'विनोदकुमार शुक्ल (Vinod Kumar Shukla)',
    type: 'pdf',
    url: '/samples/deewar-me-ek-khidki-rahti-thi.pdf',
    mimeType: 'application/pdf',
    fileKey: 'file_pdf_deewar',
    tags: ['Hindi Lit', 'Fiction'],
    totalUnits: 149,
    readerDefaults: {
      epaperMode: 'canvas',
      epaperFilter: true,
      epaperColorMode: 'smart',
      fitMode: 'width',
      canvasZoom: 1.0,
      autoCrop: true,
      contrast: 1.35,
    },
  },
  {
    id: 'book_philosophy_russell',
    title: 'The Problems of Philosophy',
    author: 'Bertrand Russell',
    type: 'html',
    url: '/books/problems-of-philosophy-russell.html',
    mimeType: 'text/html',
    fileKey: 'file_html_russell',
    tags: ['Philosophy', 'Classics'],
    totalUnits: 1,
    readerDefaults: {
      htmlAllowJs: false,
    },
  },
  {
    id: 'book_physics_einstein',
    title: 'Relativity: The Special and General Theory',
    author: 'Albert Einstein',
    type: 'html',
    url: '/books/relativity-einstein.html',
    mimeType: 'text/html',
    fileKey: 'file_html_einstein',
    tags: ['Physics', 'Cosmology'],
    totalUnits: 1,
    readerDefaults: {
      htmlAllowJs: false,
    },
  },
  {
    id: 'book_communism_primer',
    title: 'Communism: Theory, History, and Critical Perspectives',
    author: 'Inkly Study Guide',
    type: 'html',
    url: '/books/communism-theory-history-and-critiques.html',
    mimeType: 'text/html',
    fileKey: 'file_html_communism_primer',
    tags: ['Political Theory', 'History'],
    totalUnits: 1,
    readerDefaults: {
      htmlAllowJs: false,
    },
  },
  {
    id: 'book_communist_manifesto',
    title: 'The Communist Manifesto',
    author: 'Karl Marx & Friedrich Engels',
    type: 'html',
    url: '/books/communist-manifesto-marx-engels.html',
    mimeType: 'text/html',
    fileKey: 'file_html_manifesto',
    tags: ['Political Theory', 'Classics'],
    totalUnits: 1,
    readerDefaults: {
      htmlAllowJs: false,
    },
  },
  {
    id: 'book_meditations_aurelius',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    type: 'html',
    url: '/books/meditations-marcus-aurelius.html',
    mimeType: 'text/html',
    fileKey: 'file_html_meditations',
    tags: ['Philosophy', 'Classics'],
    totalUnits: 1,
    readerDefaults: {
      htmlAllowJs: false,
    },
  },
];

export async function clearAppCaches(): Promise<number> {
  let cleared = 0;
  try {
    localStorage.removeItem(LEGACY_SEED_KEY);
  } catch {
    // Ignore storage access errors
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      for (const k of keys) {
        if (await window.caches.delete(k)) cleared++;
      }
    } catch {
      // Ignore CacheStorage errors in unsupported environments
    }
  }
  return cleared;
}

async function cleanupLegacyDummyData(): Promise<void> {
  for (const id of LEGACY_DUMMY_ITEM_IDS) {
    const existing = await db.items.get(id);
    if (existing) {
      await deleteItemCascade(id);
    }
  }
  await db.notes.bulkDelete(LEGACY_DUMMY_NOTE_IDS).catch(() => undefined);
  await clearAppCaches();
}

async function checkBookStatus(
  id: string,
  alreadySeeded: boolean,
  dismissed: string[]
): Promise<{ existing?: LibraryItem; shouldSeedOrRepair: boolean }> {
  if (dismissed.includes(id)) {
    return { existing: undefined, shouldSeedOrRepair: false };
  }
  const existing = await db.items.get(id);
  if (!existing) {
    return { existing: undefined, shouldSeedOrRepair: !alreadySeeded };
  }
  const blob = await readBinaryBlob(existing.fileUriOrUrl);
  return { existing, shouldSeedOrRepair: !blob };
}

export async function ensureSeededLibrary(options?: { forceRestore?: boolean }): Promise<void> {
  await requestPersistentStorage();

  const forceRestore = Boolean(options?.forceRestore);
  if (forceRestore) {
    await setAppSetting('dismissedSamples', []);
  }

  const storedVersion = await getAppSetting<number>('seededVersion', 0);
  if (storedVersion > 0 && storedVersion < SEED_VERSION) {
    await cleanupLegacyDummyData();
  } else if (storedVersion === 0) {
    // Ensure any leftovers from pre-versioned legacy seeding are purged too
    await cleanupLegacyDummyData();
  }

  const alreadySeeded = !forceRestore && storedVersion >= SEED_VERSION;
  const dismissed = forceRestore ? [] : await getAppSetting<string[]>('dismissedSamples', []);

  const statuses = await Promise.all(
    CURATED_BOOKS.map(async (spec) => ({
      spec,
      status: await checkBookStatus(spec.id, alreadySeeded, dismissed),
    }))
  );

  if (alreadySeeded && statuses.every((s) => !s.status.shouldSeedOrRepair)) {
    return;
  }

  const now = Date.now();
  const itemsToPut: LibraryItem[] = [];

  for (let i = 0; i < statuses.length; i++) {
    const { spec, status } = statuses[i];
    if (!status.shouldSeedOrRepair) continue;

    try {
      const res = await fetch(spec.url);
      if (!res.ok) continue;
      const blob = await res.blob();
      const uri = await saveBinaryFile(spec.id, spec.fileKey, blob, spec.mimeType);

      if (status.existing) {
        itemsToPut.push({
          ...status.existing,
          fileUriOrUrl: uri,
          fileSize: blob.size,
        });
      } else {
        const orderOffset = (statuses.length - i) * 60_000;
        itemsToPut.push({
          id: spec.id,
          title: spec.title,
          author: spec.author,
          type: spec.type,
          fileUriOrUrl: uri,
          mimeType: spec.mimeType,
          fileSize: blob.size,
          tags: spec.tags,
          isScanned: false,
          totalUnits: spec.totalUnits,
          progress: 0,
          lastUnit: 1,
          createdAt: now - orderOffset,
          lastOpenedAt: now - orderOffset,
        });

        if (spec.readerDefaults) {
          await db.readerStates.put({
            ...DEFAULT_READER_STATE,
            itemId: spec.id,
            ...spec.readerDefaults,
          });
        }
      }
    } catch {
      // Non-fatal if static asset is unavailable in isolated unit tests
    }
  }

  if (itemsToPut.length > 0) {
    await db.transaction('rw', [db.items], async () => {
      await db.items.bulkPut(itemsToPut);
    });
  }

  await setAppSetting('seededVersion', SEED_VERSION);
}

export async function restoreSampleLibrary(): Promise<void> {
  await ensureSeededLibrary({ forceRestore: true });
}
