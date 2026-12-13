/**
 * Uploaded assets (currently images) and the standard sizes they are rendered at.
 * The server generates one WebP per variant with sharp; the web app turns the
 * variants into a `srcset` so each device downloads the smallest adequate file.
 */

/** Standard image renditions, keyed by name, with their target width in pixels. */
export const IMAGE_VARIANTS = {
  /** List rows, pickers, avatars-sized thumbnails. */
  thumb: 320,
  /** Full-bleed on phones (375–430 CSS px at 2x). */
  mobile: 750,
  /** Tablets and the main column on small laptops. */
  tablet: 1280,
  /** Hero images on desktop and the og:image used in link previews. */
  web: 1920,
} as const;

export type ImageVariantName = keyof typeof IMAGE_VARIANTS;

export const IMAGE_VARIANT_NAMES = Object.keys(IMAGE_VARIANTS) as ImageVariantName[];

/** MIME types accepted for image uploads (sniffed from the bytes server-side). */
export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  // iPhone photos. Decoded server-side; most non-Safari browsers can't render them.
  "image/heic",
  "image/heif",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/tiff",
] as const;

/**
 * File extensions for the upload picker's `accept`, alongside the MIME types:
 * some browsers and OSes report HEIC files with an empty or generic type.
 */
export const ACCEPTED_IMAGE_EXTENSIONS = [".heic", ".heif"] as const;

/** Upload size limit for a single image, in bytes. */
export const MAX_IMAGE_UPLOAD_BYTES = 20 * 1024 * 1024;

export interface ImageAssetVariant {
  name: ImageVariantName;
  /** Path the variant is served from, relative to the app origin. */
  url: string;
  width: number;
  height: number;
  mimeType: string;
  byteSize: number;
}

/** An uploaded image as the API returns it. */
export interface ImageAsset {
  identifier: string;
  kind: "Image";
  /** Dimensions of the original upload (after EXIF auto-rotation). */
  width: number;
  height: number;
  /** `#rrggbb`, suitable as a background while the image loads. */
  dominantColor?: string;
  alt: string;
  originalName: string;
  createdAt: string;
  variants: ImageAssetVariant[];
}
