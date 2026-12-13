import { describe, expect, it } from "vitest";
import { makeImageAssetFixture } from "../../test/fixtures/image-asset";
import { recipeDisplayImage, recipeImageProps } from "./recipe-image";

describe("recipeDisplayImage", () => {
  it("uses the recipe's own image when present", () => {
    expect(recipeDisplayImage({ name: "Soup", image: ["https://example.test/soup.jpg"] })).toBe(
      "https://example.test/soup.jpg",
    );
  });

  it("falls back to a deterministic placeholder chosen from the name", () => {
    const first = recipeDisplayImage({ name: "Same Name", image: [] });
    const second = recipeDisplayImage({ name: "Same Name", image: [] });
    expect(first).toBe(second);
    expect(first).toMatch(/^\/assets\/placeholder-\d\.png$/);
  });

  it("different names can pick different placeholders", () => {
    const placeholders = new Set(
      ["Recipe A", "Recipe B", "Recipe C", "Recipe D", "Recipe E", "Recipe F"].map((name) =>
        recipeDisplayImage({ name, image: [] }),
      ),
    );
    // Not guaranteed to hit all six, but a hash over six distinct names landing on
    // only one bucket would indicate the hash is broken.
    expect(placeholders.size).toBeGreaterThan(1);
  });
});

describe("uploaded cover photos", () => {
  const imageAsset = makeImageAssetFixture();

  it("recipeDisplayImage prefers the uploaded photo over image URLs", () => {
    expect(
      recipeDisplayImage({ name: "Pie", image: ["https://example.test/pie.jpg"], imageAsset }),
    ).toBe("/api/assets/a1/tablet");
  });

  it("recipeImageProps gives a responsive srcset for an uploaded photo", () => {
    const props = recipeImageProps({ name: "Pie", image: [], imageAsset }, "48px");
    expect(props.sizes).toBe("48px");
    expect(props.srcSet).toContain("/api/assets/a1/thumb 320w");
  });

  it("recipeImageProps falls back to a plain src without one", () => {
    expect(
      recipeImageProps({ name: "Pie", image: ["https://example.test/pie.jpg"] }, "48px"),
    ).toEqual({
      src: "https://example.test/pie.jpg",
    });
  });
});
