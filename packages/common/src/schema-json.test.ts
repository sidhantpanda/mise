import { describe, expect, it } from "vitest";
import {
  asString,
  asStringArray,
  compactObject,
  findRecipeJsonLd,
  findRecipeJsonLds,
  httpUrl,
  isRecipeNode,
  isRecord,
  schemaAuthorOf,
  schemaUrlOf,
} from "./schema-json.js";

describe("isRecord", () => {
  it("accepts a plain object", () => {
    expect(isRecord({})).toBe(true);
  });

  it("rejects arrays", () => {
    expect(isRecord([])).toBe(false);
  });

  it("rejects null", () => {
    expect(isRecord(null)).toBe(false);
  });

  it("rejects primitives", () => {
    expect(isRecord("x")).toBe(false);
    expect(isRecord(1)).toBe(false);
  });
});

describe("asString", () => {
  it("passes through a string", () => {
    expect(asString("hi")).toBe("hi");
  });

  it("returns undefined for anything else", () => {
    expect(asString(1)).toBeUndefined();
    expect(asString(undefined)).toBeUndefined();
    expect(asString(null)).toBeUndefined();
  });
});

describe("asStringArray", () => {
  it("filters an array down to its string entries", () => {
    expect(asStringArray(["a", 1, "b", null])).toEqual(["a", "b"]);
  });

  it("wraps a bare string in an array", () => {
    expect(asStringArray("solo")).toEqual(["solo"]);
  });

  it("returns undefined for anything else", () => {
    expect(asStringArray(1)).toBeUndefined();
    expect(asStringArray(null)).toBeUndefined();
  });
});

describe("isRecipeNode", () => {
  it("accepts @type: Recipe", () => {
    expect(isRecipeNode({ "@type": "Recipe" })).toBe(true);
  });

  it("accepts @type as an array containing Recipe", () => {
    expect(isRecipeNode({ "@type": ["Recipe", "Thing"] })).toBe(true);
  });

  it("rejects an unrelated type", () => {
    expect(isRecipeNode({ "@type": "Thing" })).toBe(false);
  });

  it("rejects non-records", () => {
    expect(isRecipeNode(null)).toBe(false);
    expect(isRecipeNode([{ "@type": "Recipe" }])).toBe(false);
  });
});

describe("findRecipeJsonLd", () => {
  it("finds a bare recipe node", () => {
    const node = { "@type": "Recipe", name: "Soup" };
    expect(findRecipeJsonLd(node)).toBe(node);
  });

  it("finds a recipe nested inside @graph", () => {
    const node = { "@type": "Recipe", name: "Soup" };
    const doc = { "@graph": [{ "@type": "WebPage" }, node] };
    expect(findRecipeJsonLd(doc)).toBe(node);
  });

  it("returns undefined when there is no recipe", () => {
    expect(findRecipeJsonLd({ "@graph": [{ "@type": "WebPage" }] })).toBeUndefined();
    expect(findRecipeJsonLd({})).toBeUndefined();
    expect(findRecipeJsonLd(null)).toBeUndefined();
  });
});

describe("findRecipeJsonLds", () => {
  it("returns every match from an @graph", () => {
    const a = { "@type": "Recipe", name: "A" };
    const b = { "@type": "Recipe", name: "B" };
    const doc = { "@graph": [{ "@type": "WebPage" }, a, b] };
    expect(findRecipeJsonLds(doc)).toEqual([a, b]);
  });

  it("flattens nested arrays", () => {
    const a = { "@type": "Recipe", name: "A" };
    const b = { "@type": "Recipe", name: "B" };
    expect(findRecipeJsonLds([[a], [b]])).toEqual([a, b]);
  });

  it("returns a single-element array for a bare recipe node", () => {
    const a = { "@type": "Recipe", name: "A" };
    expect(findRecipeJsonLds(a)).toEqual([a]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(findRecipeJsonLds({ "@graph": [{ "@type": "WebPage" }] })).toEqual([]);
    expect(findRecipeJsonLds(null)).toEqual([]);
  });
});

describe("compactObject", () => {
  it("strips undefined, null, empty string, and empty array", () => {
    expect(
      compactObject({
        a: undefined,
        b: null,
        c: "",
        d: [] as string[],
        e: "kept",
      }),
    ).toEqual({ e: "kept" });
  });

  // This asymmetry is load-bearing in toRecipeDTO: a rating of 0, or a false flag,
  // must survive compaction rather than being treated as "absent".
  it("keeps false and 0", () => {
    expect(compactObject({ flag: false, count: 0 })).toEqual({ flag: false, count: 0 });
  });
});

describe("httpUrl", () => {
  it.each([
    "https://www.youtube.com/watch?v=tpb8D4q7-g4",
    "http://example.com",
    "https://example.com:8443/a/b?c=d#e",
    "  https://example.com/trimmed  ",
  ])("accepts %s", (value) => {
    expect(httpUrl(value)).toBe(value.trim());
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://example.com/file",
    "//example.com/protocol-relative",
    "/relative/path",
    "https://",
    "https://exa mple.com",
    "https://user:pass@example.com",
    "",
  ])("rejects %s", (value) => {
    expect(httpUrl(value)).toBeUndefined();
  });

  it("rejects non-strings", () => {
    expect(httpUrl(42)).toBeUndefined();
    expect(httpUrl({ url: "https://example.com" })).toBeUndefined();
  });
});

describe("schemaUrlOf", () => {
  it("reads a plain URL", () => {
    expect(schemaUrlOf("https://example.com")).toBe("https://example.com");
  });

  it("prefers a VideoObject's url, then contentUrl, embedUrl and @id", () => {
    expect(
      schemaUrlOf({
        "@type": "VideoObject",
        url: "https://youtube.com/watch?v=1",
        embedUrl: "https://youtube.com/embed/1",
      }),
    ).toBe("https://youtube.com/watch?v=1");
    expect(schemaUrlOf({ contentUrl: "https://cdn.example/v.mp4", embedUrl: "https://e" })).toBe(
      "https://cdn.example/v.mp4",
    );
    expect(schemaUrlOf({ embedUrl: "https://youtube.com/embed/1" })).toBe(
      "https://youtube.com/embed/1",
    );
    expect(schemaUrlOf({ "@id": "https://example.com/#recipe" })).toBe(
      "https://example.com/#recipe",
    );
  });

  it("takes the first usable entry of an array", () => {
    expect(schemaUrlOf(["javascript:x", { url: "https://b.example" }])).toBe("https://b.example");
  });

  it("returns undefined without an http(s) URL", () => {
    expect(schemaUrlOf({ url: "javascript:alert(1)" })).toBeUndefined();
    expect(schemaUrlOf(null)).toBeUndefined();
    expect(schemaUrlOf([])).toBeUndefined();
  });
});

describe("schemaAuthorOf", () => {
  it("reads a Person with a link", () => {
    expect(
      schemaAuthorOf({
        "@type": "Person",
        name: " Pichekkista Bobby ",
        url: "https://www.youtube.com/@PICHEKKISTABOBBY",
      }),
    ).toEqual({ name: "Pichekkista Bobby", url: "https://www.youtube.com/@PICHEKKISTABOBBY" });
  });

  it("falls back to sameAs and drops unsafe links", () => {
    expect(schemaAuthorOf({ name: "A", sameAs: "https://a.example" })).toEqual({
      name: "A",
      url: "https://a.example",
    });
    expect(schemaAuthorOf({ name: "A", url: "javascript:x" })).toEqual({ name: "A" });
  });

  it("reads a bare name and the first of several authors", () => {
    expect(schemaAuthorOf("Ada")).toEqual({ name: "Ada" });
    expect(schemaAuthorOf([{ name: "First" }, { name: "Second" }])).toEqual({ name: "First" });
  });

  it("returns undefined without a name", () => {
    expect(schemaAuthorOf({ url: "https://a.example" })).toBeUndefined();
    expect(schemaAuthorOf("  ")).toBeUndefined();
    expect(schemaAuthorOf(undefined)).toBeUndefined();
  });
});
