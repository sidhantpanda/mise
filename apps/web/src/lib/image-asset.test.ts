import { describe, expect, it } from "vitest";
import { makeImageAssetFixture } from "../../test/fixtures/image-asset";
import { assetImageProps, assetVariantUrl } from "./image-asset";

describe("assetVariantUrl", () => {
  it("returns the named variant's URL", () => {
    expect(assetVariantUrl(makeImageAssetFixture(), "thumb")).toBe("/api/assets/a1/thumb");
  });

  it("falls back to the largest variant when the name is missing", () => {
    const asset = makeImageAssetFixture();
    asset.variants = asset.variants.filter((v) => v.name !== "tablet");
    expect(assetVariantUrl(asset, "tablet")).toBe("/api/assets/a1/web");
  });

  it("returns an empty string for an asset with no variants", () => {
    expect(assetVariantUrl(makeImageAssetFixture({ variants: [] }), "web")).toBe("");
  });
});

describe("assetImageProps", () => {
  it("builds a srcset over every variant width", () => {
    const props = assetImageProps(makeImageAssetFixture(), "50vw");
    expect(props).toEqual({
      src: "/api/assets/a1/tablet",
      srcSet:
        "/api/assets/a1/thumb 320w, /api/assets/a1/mobile 750w, /api/assets/a1/tablet 1280w, /api/assets/a1/web 1920w",
      sizes: "50vw",
      style: { backgroundColor: "#d35400" },
    });
  });

  it("lists a width only once when small originals share a rendition", () => {
    const props = assetImageProps(makeImageAssetFixture({ originalWidth: 600 }), "100vw", "web");
    expect(props.srcSet).toBe("/api/assets/a1/thumb 320w, /api/assets/a1/mobile 600w");
    expect(props.src).toBe("/api/assets/a1/web");
  });

  it("omits the background when there's no dominant colour", () => {
    const props = assetImageProps(makeImageAssetFixture({ dominantColor: undefined }), "10px");
    expect(props.style).toBeUndefined();
  });
});
