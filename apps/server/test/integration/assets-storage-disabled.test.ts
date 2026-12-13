import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { setUpClient, withHousehold } from "../helpers/client.js";

// Same approach as search-disabled.test.ts: this file's isolated module registry
// sees storage as unconfigured, without touching the Garage every other file uses.
vi.mock("../../src/lib/storage.js", async () => {
  const actual = await vi.importActual<typeof import("../../src/lib/storage.js")>(
    "../../src/lib/storage.js",
  );
  return { ...actual, isStorageEnabled: () => false };
});

setUpClient();

describe("image uploads without object storage", () => {
  it("POST /api/assets returns 503", async () => {
    const user = await withHousehold();
    const file = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    const res = await user.agent.post("/api/assets").attach("file", file, "x.png").expect(503);
    expect(res.body.error).toMatch(/not configured/);
  });

  it("recipes with image URLs still work", async () => {
    const user = await withHousehold();
    const res = await user.agent
      .post("/api/recipes")
      .send({ name: "Linked", image: ["https://example.com/a.jpg"] })
      .expect(201);
    expect(res.body.image).toEqual(["https://example.com/a.jpg"]);
  });
});
