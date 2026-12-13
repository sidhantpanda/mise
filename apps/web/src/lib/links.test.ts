import { describe, expect, it } from "vitest";
import { linkHost } from "./links";

describe("linkHost", () => {
  it("drops www. and falls back to the input", () => {
    expect(linkHost("https://www.youtube.com/watch?v=1")).toBe("youtube.com");
    expect(linkHost("https://vimeo.com/2")).toBe("vimeo.com");
    expect(linkHost("not a url")).toBe("not a url");
  });
});
