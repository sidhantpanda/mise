import { IMAGE_VARIANTS, type ImageAsset, type ImageVariantName } from "common";

// An uploaded image whose original is `width` px wide; larger variants are
// clamped to it exactly like the server's processImage.
export function makeImageAssetFixture(
  overrides: Partial<ImageAsset> & { originalWidth?: number } = {},
): ImageAsset {
  const { originalWidth = 2400, ...rest } = overrides;
  const id = rest.identifier ?? "a1";
  return {
    identifier: id,
    kind: "Image",
    width: originalWidth,
    height: Math.round(originalWidth * 0.75),
    dominantColor: "#d35400",
    alt: "",
    originalName: "dinner.jpg",
    createdAt: "2026-12-01T00:00:00.000Z",
    variants: (Object.entries(IMAGE_VARIANTS) as [ImageVariantName, number][]).map(
      ([name, target]) => {
        const width = Math.min(target, originalWidth);
        return {
          name,
          url: `/api/assets/${id}/${name}`,
          width,
          height: Math.round(width * 0.75),
          mimeType: "image/webp",
          byteSize: width * 40,
        };
      },
    ),
    ...rest,
  };
}
