import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  type ImageAsset,
  type ImageVariantName,
} from "common";

export type ResponsiveImageProps = {
  src: string;
  srcSet?: string;
  sizes?: string;
  style?: { backgroundColor: string };
};

/** URL of one variant, falling back to the largest available. */
export function assetVariantUrl(asset: ImageAsset, variant: ImageVariantName): string {
  const match = asset.variants.find((v) => v.name === variant);
  return (match ?? asset.variants[asset.variants.length - 1])?.url ?? "";
}

/**
 * `<img>` props for an uploaded image: a `srcset` over every distinct variant
 * width so the browser picks the smallest file that covers the rendered size at
 * the device's pixel density, and the image's dominant colour as a background
 * while it loads. `sizes` should describe the rendered width (e.g. "48px" for a
 * thumbnail, "(min-width: 1024px) 60vw, 100vw" for a hero).
 */
export function assetImageProps(
  asset: ImageAsset,
  sizes: string,
  fallback: ImageVariantName = "tablet",
): ResponsiveImageProps {
  // Variants that couldn't be upscaled share a width; a srcset must not repeat one.
  const seen = new Set<number>();
  const candidates = asset.variants.filter((v) => !seen.has(v.width) && seen.add(v.width));
  return {
    src: assetVariantUrl(asset, fallback),
    srcSet: candidates.map((v) => `${v.url} ${v.width}w`).join(", "),
    sizes,
    ...(asset.dominantColor ? { style: { backgroundColor: asset.dominantColor } } : {}),
  };
}

export const MAX_IMAGE_UPLOAD_MB = Math.round(MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024));

// Why a picked file can't be uploaded, or null when it can. The server sniffs
// the real format; this only catches the obvious cases before spending the upload.
export function imageFileProblem(file: File): string | null {
  // An empty or generic type (common for HEIC outside Safari) is left to the
  // server, which identifies the format from the bytes.
  const knownType = file.type && file.type !== "application/octet-stream";
  if (knownType && !(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "That file isn't a supported image (JPEG, PNG, HEIC, WebP, AVIF, GIF or TIFF).";
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) return `Photos must be under ${MAX_IMAGE_UPLOAD_MB} MB.`;
  return null;
}

/**
 * Whether the browser can show the picked file before it's uploaded. HEIC/HEIF
 * only renders in Safari, so those wait for the server's WebP variants.
 */
export function canPreviewLocally(file: File): boolean {
  return !/hei[cf]/i.test(file.type) && !/\.hei[cf]$/i.test(file.name);
}
