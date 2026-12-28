export interface YouTubeMeta {
  videoId: string;
  title: string;
  author?: string;
  thumbnailUrl: string;
  embedUrl: string;
}

export function parseYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        const candidate = parts[1];
        return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    // Not a valid URL
  }
  return null;
}

export function parseYouTubeStartSeconds(input: string): number {
  try {
    const url = new URL(input.trim());
    const raw = url.searchParams.get('t') || url.searchParams.get('start');
    if (!raw) return 0;
    if (/^\d+$/.test(raw)) return Number(raw);
    const match = raw.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
    if (!match) return 0;
    const h = Number(match[1] || 0);
    const m = Number(match[2] || 0);
    const s = Number(match[3] || 0);
    return h * 3600 + m * 60 + s;
  } catch {
    return 0;
  }
}

export function buildYouTubeEmbedUrl(videoId: string, startSeconds = 0): string {
  const params = new URLSearchParams({
    enablejsapi: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
  });
  if (startSeconds > 0) {
    params.set('start', String(Math.floor(startSeconds)));
  }
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    params.set('origin', window.location.origin);
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

export function sendYouTubeCommand(
  iframe: HTMLIFrameElement | null,
  func: 'seekTo' | 'playVideo' | 'pauseVideo' | 'setPlaybackRate',
  args: unknown[] = []
): void {
  iframe?.contentWindow?.postMessage(
    JSON.stringify({ event: 'command', func, args }),
    '*'
  );
}

export function sendYouTubeListeningHandshake(iframe: HTMLIFrameElement | null): void {
  iframe?.contentWindow?.postMessage(
    JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
    '*'
  );
}

export async function fetchYouTubeMeta(inputUrl: string): Promise<YouTubeMeta | null> {
  const videoId = parseYouTubeId(inputUrl);
  if (!videoId) return null;

  const fallback: YouTubeMeta = {
    videoId,
    title: `YouTube Video (${videoId})`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embedUrl: buildYouTubeEmbedUrl(videoId, parseYouTubeStartSeconds(inputUrl)),
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return fallback;
    const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
    return {
      videoId,
      title: data.title || fallback.title,
      author: data.author_name,
      thumbnailUrl: data.thumbnail_url || fallback.thumbnailUrl,
      embedUrl: fallback.embedUrl,
    };
  } catch {
    return fallback;
  }
}
