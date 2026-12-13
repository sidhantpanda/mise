// "youtube.com" from "https://www.youtube.com/watch?v=…" — a readable label for a
// link whose page title we don't know.
export function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
