import { describe, expect, it } from "vitest";
import {
  formatTimestamp,
  parseYouTubeUrl,
  recipeYouTubeVideo,
  stepVideoStart,
  youTubeEmbedUrl,
} from "./youtube";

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
  it("uses the privacy-enhanced domain with the JS API, without other channels' videos", () => {
    expect(youTubeEmbedUrl({ id: ID, short: false })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&enablejsapi=1`,
    );
  });

  it("carries the start time", () => {
    expect(youTubeEmbedUrl({ id: ID, short: false, start: 90 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&enablejsapi=1&start=90`,
    );
  });

  it("can autoplay, for a timestamp clicked before the player loaded", () => {
    expect(youTubeEmbedUrl({ id: ID, short: false, start: 90 }, { autoplay: true })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&enablejsapi=1&start=90&autoplay=1`,
    );
  });
});

describe("stepVideoStart", () => {
  it("reads a step link's start time in the same video", () => {
    expect(stepVideoStart(`https://www.youtube.com/watch?v=${ID}&t=178s`, ID)).toBe(178);
    expect(stepVideoStart(`https://youtu.be/${ID}?t=1m6s`, ID)).toBe(66);
  });

  it("ignores links without a start time, to another video, or not on YouTube", () => {
    expect(stepVideoStart(`https://www.youtube.com/watch?v=${ID}`, ID)).toBeUndefined();
    expect(stepVideoStart("https://www.youtube.com/watch?v=AAAAAAAAAAA&t=10", ID)).toBeUndefined();
    expect(stepVideoStart("https://example.com/step?t=10", ID)).toBeUndefined();
    expect(stepVideoStart(undefined, ID)).toBeUndefined();
  });
});

describe("formatTimestamp", () => {
  it.each([
    [0, "0:00"],
    [5, "0:05"],
    [178, "2:58"],
    [874, "14:34"],
    [3723, "1:02:03"],
  ])("%i seconds → %s", (seconds, label) => {
    expect(formatTimestamp(seconds)).toBe(label);
  });
});

describe("recipeYouTubeVideo", () => {
  it("prefers the video's own link, falling back to its embed link", () => {
    expect(
      recipeYouTubeVideo({ video: { "@type": "VideoObject", url: `https://youtu.be/${ID}` } })?.id,
    ).toBe(ID);
    expect(
      recipeYouTubeVideo({
        video: {
          "@type": "VideoObject",
          url: "https://example.com/page",
          embedUrl: `https://www.youtube.com/embed/${ID}`,
        },
      })?.id,
    ).toBe(ID);
    expect(recipeYouTubeVideo({})).toBeNull();
  });
});
