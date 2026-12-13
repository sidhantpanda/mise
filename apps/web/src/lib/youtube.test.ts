import { describe, expect, it } from "vitest";
import { parseYouTubeUrl, youTubeEmbedUrl } from "./youtube";

const ID = "tpb8D4q7-g4";

describe("parseYouTubeUrl", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
  ])("finds the video in %s", (link) => {
    expect(parseYouTubeUrl(link)).toEqual({ id: ID, short: false });
  });

  it("marks Shorts as vertical", () => {
    expect(parseYouTubeUrl(`https://www.youtube.com/shorts/${ID}`)).toEqual({
      id: ID,
      short: true,
    });
  });

  it.each([
    ["t=90", 90],
    ["t=90s", 90],
    ["t=1m30s", 90],
    ["t=1h2m3s", 3723],
    ["start=45", 45],
  ])("reads the start time from %s", (query, start) => {
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?${query}`)?.start).toBe(start);
  });

  it("ignores a malformed start time", () => {
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=soon`)).toEqual({ id: ID, short: false });
  });

  it.each([
    undefined,
    "not a url",
    "https://vimeo.com/123456",
    "https://www.youtube.com/@PICHEKKISTABOBBY",
    "https://www.youtube.com/watch",
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${ID}%22onload%3D`,
    `https://evil.example/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `javascript:alert(1)//youtube.com/watch?v=${ID}`,
  ])("returns null for %s", (link) => {
    expect(parseYouTubeUrl(link)).toBeNull();
  });
});

describe("youTubeEmbedUrl", () => {
  it("uses the privacy-enhanced domain, without related videos from other channels", () => {
    expect(youTubeEmbedUrl({ id: ID, short: false })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
    );
  });

  it("carries the start time", () => {
    expect(youTubeEmbedUrl({ id: ID, short: false, start: 90 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&start=90`,
    );
  });
});
