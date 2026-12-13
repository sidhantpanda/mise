import { describe, expect, it } from "vitest";
import type { Recipe as PrismaRecipe } from "@prisma/client";
import { toMealDTO, toPantryDTO, toRecipeDTO, toShoppingDTO } from "../../src/lib/mappers.js";

type Recipe = PrismaRecipe & { createdBy?: { displayName: string } | null };

function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: "r1",
    householdId: "h1",
    name: "",
    description: "",
    image: [],
    authorName: "",
    authorUrl: "",
    videoUrl: "",
    sourceUrl: "",
    imageAssetId: null,
    datePublished: "",
    prepTime: "",
    cookTime: "",
    performTime: "",
    totalTime: "",
    cookingMethod: "",
    recipeYield: "",
    howToYield: null,
    recipeCategory: "",
    recipeCuisine: "",
    keywords: [],
    suitableForDiet: [],
    recipeIngredient: [],
    recipeInstructions: [],
    estimatedCost: null,
    supply: null,
    tool: null,
    nutrition: null,
    schemaJson: null,
    ratingValue: null,
    ratingCount: null,
    createdById: null,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    createdBy: null,
    ...overrides,
  } as Recipe;
}

describe("toRecipeDTO", () => {
  it("prefers the column value over the schemaJson value", () => {
    const dto = toRecipeDTO(
      makeRecipe({ name: "Column Name", schemaJson: { name: "Schema Name" } }),
    );
    expect(dto.name).toBe("Column Name");
  });

  it("falls back to the schemaJson value when the column is empty", () => {
    const dto = toRecipeDTO(makeRecipe({ name: "", schemaJson: { name: "Schema Name" } }));
    expect(dto.name).toBe("Schema Name");
  });

  it("builds aggregateRating from ratingValue/ratingCount only when both are non-null", () => {
    const dto = toRecipeDTO(makeRecipe({ ratingValue: 4.5, ratingCount: 10 }));
    expect(dto.aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: 4.5,
      ratingCount: 10,
    });
  });

  it("falls back to schemaJson.aggregateRating when either rating column is null", () => {
    const schemaRating = { "@type": "AggregateRating", ratingValue: 3, ratingCount: 2 };
    const dto = toRecipeDTO(
      makeRecipe({
        ratingValue: null,
        ratingCount: null,
        schemaJson: { aggregateRating: schemaRating },
      }),
    );
    expect(dto.aggregateRating).toEqual(schemaRating);

    const dtoPartial = toRecipeDTO(
      makeRecipe({
        ratingValue: 4,
        ratingCount: null,
        schemaJson: { aggregateRating: schemaRating },
      }),
    );
    expect(dtoPartial.aggregateRating).toEqual(schemaRating);
  });

  it("reports the chef as author and the Mise user as addedBy — never one for the other", () => {
    const dto = toRecipeDTO(
      makeRecipe({
        authorName: "Pichekkista Bobby",
        authorUrl: "https://www.youtube.com/@PICHEKKISTABOBBY",
        createdById: "u1",
        createdBy: { displayName: "Sidhant" },
      }),
    );
    expect(dto.author).toEqual({
      "@type": "Person",
      name: "Pichekkista Bobby",
      url: "https://www.youtube.com/@PICHEKKISTABOBBY",
    });
    expect(dto.addedBy).toEqual({ identifier: "u1", name: "Sidhant" });
  });

  it("omits author without a chef, and addedBy without a joined user", () => {
    const dto = toRecipeDTO(makeRecipe({ createdById: null, createdBy: null }));
    expect(dto).not.toHaveProperty("author");
    expect(dto).not.toHaveProperty("addedBy");
  });

  it("ignores a stored JSON-LD author that has no chef column (e.g. an old Mise-user author)", () => {
    const dto = toRecipeDTO(
      makeRecipe({
        schemaJson: { author: { "@type": "Person", name: "Someone", identifier: "u9" } },
      }),
    );
    expect(dto).not.toHaveProperty("author");
  });

  it("reads older recipes' chef link, video and source from the stored JSON-LD", () => {
    const dto = toRecipeDTO(
      makeRecipe({
        authorName: "Bobby",
        schemaJson: {
          author: { "@type": "Person", name: "Bobby", url: "https://example.com/bobby" },
          video: {
            "@type": "VideoObject",
            name: "How to",
            url: "https://www.youtube.com/watch?v=abc",
            embedUrl: "https://www.youtube.com/embed/abc",
            duration: "PT14M34S",
            uploadDate: "2025-06-28",
            publisher: { "@type": "Organization", name: "YouTube" },
          },
          url: "https://example.com/recipe",
        },
      }),
    );
    expect(dto.author?.url).toBe("https://example.com/bobby");
    expect(dto.video).toEqual({
      "@type": "VideoObject",
      url: "https://www.youtube.com/watch?v=abc",
      name: "How to",
      duration: "PT14M34S",
      embedUrl: "https://www.youtube.com/embed/abc",
    });
    expect(dto.isBasedOn).toBe("https://example.com/recipe");
  });

  it("prefers columns over the stored JSON-LD, dropping a stale VideoObject's details", () => {
    const dto = toRecipeDTO(
      makeRecipe({
        videoUrl: "https://vimeo.com/1",
        sourceUrl: "https://example.com/new",
        schemaJson: {
          video: { url: "https://www.youtube.com/watch?v=old", name: "Old video" },
          isBasedOn: "https://example.com/old",
        },
      }),
    );
    expect(dto.video).toEqual({ "@type": "VideoObject", url: "https://vimeo.com/1" });
    expect(dto.isBasedOn).toBe("https://example.com/new");
  });

  it("never emits a non-http(s) link from stored JSON-LD", () => {
    const dto = toRecipeDTO(
      makeRecipe({
        authorName: "X",
        schemaJson: {
          author: { name: "X", url: "javascript:alert(1)" },
          video: "javascript:alert(1)",
          isBasedOn: "data:text/html,hi",
        },
      }),
    );
    expect(dto.author).toEqual({ "@type": "Person", name: "X" });
    expect(dto).not.toHaveProperty("video");
    expect(dto).not.toHaveProperty("isBasedOn");
  });

  it("always normalizes recipeInstructions", () => {
    const dto = toRecipeDTO(makeRecipe({ recipeInstructions: "Step one. Step two." as never }));
    expect(dto.recipeInstructions).toEqual([{ "@type": "HowToStep", text: "Step one. Step two." }]);
  });
});

describe("toPantryDTO", () => {
  it("maps quantity and nulls expires to undefined", () => {
    const dto = toPantryDTO({
      id: "p1",
      householdId: "h1",
      name: "Rice",
      category: "Grains",
      quantityValue: 2,
      quantityUnit: "kg",
      expires: null,
      location: "Pantry",
      createdAt: new Date(),
    } as never);
    expect(dto.quantity).toEqual({ "@type": "QuantitativeValue", value: 2, unitText: "kg" });
    expect(dto.expires).toBeUndefined();
  });
});

describe("toMealDTO", () => {
  it("maps a null recipeId to an empty string and a null assigneeId to undefined", () => {
    const dto = toMealDTO({
      id: "m1",
      householdId: "h1",
      date: "2026-01-01",
      mealType: "Dinner",
      recipeId: null,
      servings: 2,
      assigneeId: null,
      createdAt: new Date(),
    } as never);
    expect(dto.recipeId).toBe("");
    expect(dto.assignee).toBeUndefined();
  });
});

describe("toShoppingDTO", () => {
  it("maps a null fromRecipeId to undefined", () => {
    const dto = toShoppingDTO({
      id: "s1",
      householdId: "h1",
      name: "Milk",
      quantity: "1L",
      category: "Dairy",
      checked: false,
      fromRecipeId: null,
      createdAt: new Date(),
    } as never);
    expect(dto.fromRecipeId).toBeUndefined();
  });
});
