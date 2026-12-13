// Recognises YouTube links so a recipe's video can be embedded in place.

export type YouTubeVideo = {
  id: string;
  /** Seconds into the video to start at, from a `t=` / `start=` parameter. */
  start?: number;
  /** A YouTube Short — vertical, so it needs a portrait frame. */
  short: boolean;
};

const HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

// Video ids are exactly 11 URL-safe base64 characters. Validating the shape (not
// just "some path segment") is what makes the id safe to put in an embed URL.
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

// `t=90`, `t=90s`, `t=1m30s`, `t=1h2m3s` → seconds.
function parseStart(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) || undefined;
  const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match || !match[0]) return undefined;
  const [, h = "0", m = "0", s = "0"] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s) || undefined;
}

/** The YouTube video a link points at, or null for anything else. */
export function parseYouTubeUrl(link: string | undefined): YouTubeVideo | null {
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  let id: string | undefined;
  let short = false;
  if (host === "youtu.be") {
    id = segments[0];
  } else if (segments[0] === "watch") {
    id = url.searchParams.get("v") ?? undefined;
  } else if (["embed", "shorts", "live", "v"].includes(segments[0] ?? "")) {
    id = segments[1];
    short = segments[0] === "shorts";
  }
  if (!id || !VIDEO_ID.test(id)) return null;

  const start = parseStart(url.searchParams.get("t") ?? url.searchParams.get("start"));
  return { id, short, ...(start ? { start } : {}) };
}

/**
 * Privacy-enhanced embed URL: youtube-nocookie.com sets no cookies until the
 * viewer presses play.
 */
export function youTubeEmbedUrl(video: YouTubeVideo): string {
  const params = new URLSearchParams({ rel: "0" });
  if (video.start) params.set("start", String(video.start));
  return `https://www.youtube-nocookie.com/embed/${video.id}?${params}`;
}
