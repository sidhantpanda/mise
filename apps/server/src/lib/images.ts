import decodeHeic from "heic-decode";
import sharp, { type Metadata, type SharpOptions } from "sharp";
import { IMAGE_VARIANTS, type ImageVariantName } from "common";
import { AppError } from "./AppError.js";

// Pure image processing for uploads: validate, normalize and render the
// standard variants. No I/O — callers (lib/assets.ts) decide where bytes go.

// Formats we accept, keyed by what libvips reports. SVG is deliberately
// excluded (it's a document, not a raster, and can embed scripts and external
// references).
const ACCEPTED_FORMATS: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  tiff: "image/tiff",
};

// libvips reports both AVIF and HEIC as "heif"; the compression tells them
// apart. sharp's prebuilt libvips decodes AVIF itself but ships no HEVC decoder
// (patent-encumbered), so HEIC — what iPhones shoot — is decoded by libheif
// (WebAssembly, via heic-decode) and handed to sharp as raw pixels.
const HEIF_COMPRESSIONS: Record<string, string> = {
  av1: "image/avif",
  hevc: "image/heic",
};

// Guard against decompression bombs: a tiny file that decodes to gigapixels.
// 100 MP covers any phone or prosumer camera.
const MAX_INPUT_PIXELS = 100_000_000;

const WEBP_QUALITY = 80;

export type ImageVariantOutput = {
  name: ImageVariantName;
  width: number;
  height: number;
  data: Buffer;
  mimeType: "image/webp";
};

export type ProcessedImage = {
  mimeType: string;
  /** Display dimensions of the original, after applying EXIF orientation. */
  width: number;
  height: number;
  dominantColor: string;
  /**
   * One entry per IMAGE_VARIANTS name. Variants whose target exceeds the
   * original are never upscaled, so several names can share one rendition — they
   * reference the very same `data` buffer (dedupe by identity before storing).
   */
  variants: ImageVariantOutput[];
};

const unsupported = () =>
  new AppError(415, "Unsupported image. Upload a JPEG, PNG, HEIC, WebP, AVIF, GIF or TIFF photo.");

// libheif runs in one WebAssembly instance whose heap grows to fit the largest
// decode (~600 MB resident for a 12 MP photo) and never shrinks. Decoding one
// HEIC at a time keeps concurrent uploads from stacking that up.
let heicQueue: Promise<unknown> = Promise.resolve();
function decodeHeicSerially(input: Buffer) {
  const run = heicQueue.then(() => decodeHeic({ buffer: input }));
  heicQueue = run.catch(() => undefined);
  return run;
}

// What to feed sharp for the pixels: the upload itself, or decoded raw RGBA.
type Source = { data: Buffer; options: SharpOptions; width: number; height: number };

async function decodeSource(input: Buffer, metadata: Metadata): Promise<Source> {
  const options = { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" as const };
  if (metadata.format === "heif" && metadata.compression === "hevc") {
    // libheif applies the HEIC rotation/mirror transforms while decoding, and
    // raw pixels carry no EXIF, so nothing downstream rotates them again.
    const image = await decodeHeicSerially(input);
    return {
      data: Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength),
      options: {
        ...options,
        raw: { width: image.width, height: image.height, channels: 4 },
      },
      width: image.width,
      height: image.height,
    };
  }
  // autoOrient() later bakes EXIF rotation into the pixels; these are the
  // dimensions after it.
  return { data: input, options, ...metadata.autoOrient };
}

function hex(n: number) {
  return Math.round(n).toString(16).padStart(2, "0");
}

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  let metadata: Metadata;
  try {
    // Header-only read, so the pixel limit is checked explicitly below (with a
    // clearer error) rather than by sharp here.
    metadata = await sharp(input, { limitInputPixels: false }).metadata();
  } catch {
    throw unsupported();
  }
  const mimeType =
    metadata.format === "heif"
      ? HEIF_COMPRESSIONS[metadata.compression ?? ""]
      : ACCEPTED_FORMATS[metadata.format];
  if (!mimeType) throw unsupported();
  if (!metadata.autoOrient?.width || !metadata.autoOrient?.height) throw unsupported();
  if (metadata.width * metadata.height > MAX_INPUT_PIXELS) {
    throw new AppError(413, "That image is too large — upload one under 100 megapixels.");
  }

  let width: number;
  let height: number;
  let dominantColor: string;
  let rendered: Map<number, { data: Buffer; width: number; height: number }>;
  try {
    const source = await decodeSource(input, metadata);
    ({ width, height } = source);
    // The WebP encoder drops all metadata (EXIF, GPS, XMP) since we never call
    // keepMetadata().
    const base = () => sharp(source.data, source.options).autoOrient();

    // Orientation-invariant, so computed without rotating.
    const { dominant } = await sharp(source.data, source.options).stats();
    dominantColor = `#${hex(dominant.r)}${hex(dominant.g)}${hex(dominant.b)}`;

    // Render each distinct effective width once.
    const targets = [
      ...new Set(Object.values(IMAGE_VARIANTS).map((target) => Math.min(target, width))),
    ];
    rendered = new Map(
      await Promise.all(
        targets.map(async (target) => {
          const out = await base()
            .resize({ width: target, withoutEnlargement: true })
            .webp({ quality: WEBP_QUALITY })
            .toBuffer({ resolveWithObject: true });
          const entry = { data: out.data, width: out.info.width, height: out.info.height };
          return [target, entry] as const;
        }),
      ),
    );
  } catch {
    // Header parsed but the pixel data didn't decode (truncated/corrupt file).
    throw unsupported();
  }

  const variants = (Object.entries(IMAGE_VARIANTS) as [ImageVariantName, number][]).map(
    ([name, target]) => {
      const out = rendered.get(Math.min(target, width))!;
      return { name, ...out, mimeType: "image/webp" as const };
    },
  );

  return { mimeType, width, height, dominantColor, variants };
}
