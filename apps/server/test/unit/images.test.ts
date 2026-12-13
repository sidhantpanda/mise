import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { IMAGE_VARIANTS, IMAGE_VARIANT_NAMES } from "common";
import { processImage } from "../../src/lib/images.js";

function solid(width: number, height: number, background = "#c0392b") {
  return sharp({ create: { width, height, channels: 3, background } });
}

describe("processImage", () => {
  it("renders every standard variant as WebP at its target width", async () => {
    const input = await solid(2400, 1600).jpeg().toBuffer();
    const result = await processImage(input);

    expect(result).toMatchObject({ mimeType: "image/jpeg", width: 2400, height: 1600 });
    expect(result.variants.map((v) => v.name)).toEqual(IMAGE_VARIANT_NAMES);
    for (const variant of result.variants) {
      expect(variant.width).toBe(IMAGE_VARIANTS[variant.name]);
      expect(variant.height).toBe(Math.round((variant.width * 1600) / 2400));
      expect(variant.mimeType).toBe("image/webp");
      const meta = await sharp(variant.data).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(variant.width);
    }
  });

  it("reports the dominant colour as hex", async () => {
    const result = await processImage(await solid(400, 300, "#336699").png().toBuffer());
    expect(result.dominantColor).toMatch(/^#[0-9a-f]{6}$/);
    // stats().dominant is bucketed, so allow a little slack per channel.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(result.dominantColor.slice(i, i + 2), 16));
    expect(Math.abs(r - 0x33)).toBeLessThan(16);
    expect(Math.abs(g - 0x66)).toBeLessThan(16);
    expect(Math.abs(b - 0x99)).toBeLessThan(16);
  });

  it("never upscales: larger variants share the original-size rendition", async () => {
    const result = await processImage(await solid(500, 400).png().toBuffer());
    const byName = Object.fromEntries(result.variants.map((v) => [v.name, v]));

    expect(byName.thumb.width).toBe(320);
    expect(byName.mobile.width).toBe(500);
    expect(byName.tablet.width).toBe(500);
    expect(byName.web.width).toBe(500);
    // Same buffer object, so callers store it once.
    expect(byName.tablet.data).toBe(byName.mobile.data);
    expect(byName.web.data).toBe(byName.mobile.data);
    expect(new Set(result.variants.map((v) => v.data)).size).toBe(2);
  });

  it("applies EXIF orientation and strips metadata from variants", async () => {
    // Orientation 6 = stored landscape, displayed rotated 90° (portrait).
    const input = await solid(1600, 1200)
      .withMetadata({ orientation: 6 })
      .withExif({ IFD0: { Artist: "Someone private" } })
      .jpeg()
      .toBuffer();
    const result = await processImage(input);

    expect(result).toMatchObject({ width: 1200, height: 1600 });
    const web = result.variants.find((v) => v.name === "web")!;
    expect(web).toMatchObject({ width: 1200, height: 1600 });
    const meta = await sharp(web.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
  });

  it.each([
    ["WebP", () => solid(64, 64).webp().toBuffer(), "image/webp"],
    ["GIF", () => solid(64, 64).gif().toBuffer(), "image/gif"],
    ["AVIF", () => solid(64, 64).avif().toBuffer(), "image/avif"],
    ["TIFF", () => solid(64, 64).tiff().toBuffer(), "image/tiff"],
  ])("accepts %s", async (_label, make, mimeType) => {
    const result = await processImage(await make());
    expect(result.mimeType).toBe(mimeType);
  });

  it.each([
    ["SVG", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>")],
    ["plain text", Buffer.from("definitely not an image")],
    ["an empty file", Buffer.alloc(0)],
  ])("rejects %s with 415", async (_label, input) => {
    await expect(processImage(input)).rejects.toMatchObject({ status: 415 });
  });

  it("rejects a truncated image with 415", async () => {
    const full = await solid(800, 600).jpeg().toBuffer();
    await expect(processImage(full.subarray(0, 400))).rejects.toMatchObject({ status: 415 });
  });

  it("rejects images over the pixel limit with 413 before decoding", async () => {
    // 12000 × 9000 = 108 MP, just over the 100 MP cap. PNG of a flat colour stays tiny.
    const input = await solid(12000, 9000).png({ compressionLevel: 9 }).toBuffer();
    await expect(processImage(input)).rejects.toMatchObject({ status: 413 });
  });

  describe("HEIC (iPhone photos)", () => {
    // 1200×600 as stored (red left half, blue right) with a 90° rotation transform,
    // so it displays as a 600×1200 portrait with red on top — what an iPhone
    // portrait shot looks like inside the container.
    const heic = readFileSync(new URL("../fixtures/rotated.heic", import.meta.url));

    async function pixel(data: Buffer, at: "top" | "bottom") {
      const raw = await sharp(data).raw().toBuffer({ resolveWithObject: true });
      const { width, height, channels } = raw.info;
      const y = at === "top" ? 5 : height - 5;
      const i = (y * width + Math.floor(width / 2)) * channels;
      return [raw.data[i], raw.data[i + 1], raw.data[i + 2]];
    }

    it("decodes HEVC HEIC and applies its rotation once", async () => {
      const result = await processImage(heic);
      expect(result).toMatchObject({ mimeType: "image/heic", width: 600, height: 1200 });

      const web = result.variants.find((v) => v.name === "web")!;
      expect(web).toMatchObject({ width: 600, height: 1200 });
      const [r, , b] = await pixel(web.data, "top");
      expect(r).toBeGreaterThan(200);
      expect(b).toBeLessThan(50);
      const [r2, , b2] = await pixel(web.data, "bottom");
      expect(r2).toBeLessThan(50);
      expect(b2).toBeGreaterThan(200);

      const thumb = result.variants.find((v) => v.name === "thumb")!;
      expect(thumb).toMatchObject({ width: 320, height: 640 });
      expect((await sharp(thumb.data).metadata()).format).toBe("webp");
    });

    it("handles concurrent HEIC uploads", async () => {
      const results = await Promise.all([processImage(heic), processImage(heic)]);
      expect(results.map((r) => r.width)).toEqual([600, 600]);
    });

    it("rejects a truncated HEIC with 415", async () => {
      await expect(processImage(heic.subarray(0, 1200))).rejects.toMatchObject({ status: 415 });
    });
  });
});
