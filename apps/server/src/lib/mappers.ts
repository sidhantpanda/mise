import type {
  PantryItem as PrismaPantryItem,
  PlannedMeal as PrismaPlannedMeal,
  Recipe as PrismaRecipe,
  ShoppingItem as PrismaShoppingItem,
} from "@prisma/client";
import {
  asString,
  compactObject,
  httpUrl,
  isRecord,
  normalizeRecipeInstructions,
  schemaAuthorOf,
  schemaUrlOf,
  type RecipeVideo,
} from "common";
import { env } from "../env.js";
import { assetVariantPath, toImageAssetDTO, type AssetWithVariants } from "./assets.js";

// These output shapes mirror the types in packages/common/src/models.ts exactly
// so the frontend can consume API responses without remapping.

type Nutrition = {
  "@type": "NutritionInformation";
  calories?: string;
  proteinContent?: string;
  carbohydrateContent?: string;
  fatContent?: string;
};

// Two different people: `author` is the chef the recipe comes from (Schema.org),
// present only when one is recorded; `addedBy` is the household member who saved
// it, resolved from their user id so the name is always current and the client
// can detect "your" recipes by id (not by name).
//
// The chef's link, the video and the source have columns, but recipes saved
// before those existed only carry them in the stored JSON-LD, so each falls back
// to it (writes keep the two in step — see applyLinkFields).
//
// An uploaded cover (`imageAsset`) wins over stored image URLs: `image` then holds
// its largest variant as an absolute URL (what Schema.org consumers, exports and
// og:image need), while `imageAsset` carries every variant for responsive display.
export function toRecipeDTO(
  r: PrismaRecipe & {
    createdBy?: { displayName: string } | null;
    imageAsset?: AssetWithVariants | null;
  },
) {
  const {
    imageAsset: _staleAsset,
    imageAssetId: _staleAssetId,
    addedBy: _staleAddedBy,
    author: storedAuthor,
    video: storedVideo,
    isBasedOn: storedSource,
    ...schemaJson
  } = isRecord(r.schemaJson) ? r.schemaJson : {};
  const author = toAuthor(r.authorName, r.authorUrl, storedAuthor);
  const video = toVideo(r.videoUrl || schemaUrlOf(storedVideo), storedVideo);
  const isBasedOn = r.sourceUrl || schemaUrlOf(storedSource) || schemaUrlOf(schemaJson.url);
  const imageAsset = r.imageAsset ? toImageAssetDTO(r.imageAsset) : undefined;
  const optionalFields = compactObject({
    performTime: r.performTime || asString(schemaJson.performTime),
    cookingMethod: r.cookingMethod || asString(schemaJson.cookingMethod),
    yield: r.howToYield ?? schemaJson.yield,
    estimatedCost: r.estimatedCost ?? schemaJson.estimatedCost,
    supply: r.supply ?? schemaJson.supply,
    tool: r.tool ?? schemaJson.tool,
    nutrition: (r.nutrition as Nutrition | null) ?? schemaJson.nutrition,
    aggregateRating:
      r.ratingValue != null && r.ratingCount != null
        ? {
            "@type": "AggregateRating" as const,
            ratingValue: r.ratingValue,
            ratingCount: r.ratingCount,
          }
        : schemaJson.aggregateRating,
  });

  return {
    ...schemaJson,
    ...optionalFields,
    "@context": "https://schema.org" as const,
    "@type": "Recipe" as const,
    identifier: r.id,
    name: r.name || asString(schemaJson.name) || "",
    description: r.description || asString(schemaJson.description) || "",
    image: imageAsset
      ? [`${env.WEB_ORIGIN}${assetVariantPath(imageAsset.identifier, "web")}`]
      : r.image,
    ...(imageAsset ? { imageAsset } : {}),
    ...(author ? { author } : {}),
    ...(r.createdById && r.createdBy
      ? { addedBy: { identifier: r.createdById, name: r.createdBy.displayName } }
      : {}),
    ...(video ? { video } : {}),
    ...(isBasedOn ? { isBasedOn } : {}),
    datePublished: r.datePublished || asString(schemaJson.datePublished) || "",
    prepTime: r.prepTime || asString(schemaJson.prepTime) || "",
    cookTime: r.cookTime || asString(schemaJson.cookTime) || "",
    totalTime: r.totalTime || asString(schemaJson.totalTime) || "",
    recipeYield: r.recipeYield || asString(schemaJson.recipeYield) || "",
    recipeCategory: r.recipeCategory || asString(schemaJson.recipeCategory) || "",
    recipeCuisine: r.recipeCuisine || asString(schemaJson.recipeCuisine) || "",
    keywords: r.keywords,
    suitableForDiet: r.suitableForDiet,
    recipeIngredient: r.recipeIngredient,
    recipeInstructions: normalizeRecipeInstructions(r.recipeInstructions),
  };
}

function toAuthor(name: string, url: string, stored: unknown) {
  if (!name) return undefined;
  // An older row's link lives in the stored JSON-LD author, if it's the same chef.
  const storedAuthor = schemaAuthorOf(stored);
  const link = url || (storedAuthor?.name === name ? storedAuthor.url : undefined);
  return { "@type": "Person" as const, name, ...(link ? { url: link } : {}) };
}

// The details worth keeping from an imported VideoObject, while it still describes
// the same video as `url`.
function toVideo(url: string | undefined, stored: unknown): RecipeVideo | undefined {
  if (!url) return undefined;
  const same = isRecord(stored) && schemaUrlOf(stored) === url ? stored : {};
  return {
    "@type": "VideoObject",
    url,
    ...compactObject({
      name: asString(same.name),
      duration: asString(same.duration),
      embedUrl: httpUrl(same.embedUrl),
      thumbnailUrl: schemaUrlOf(same.thumbnailUrl),
    }),
  };
}

export function toPantryDTO(p: PrismaPantryItem) {
  return {
    "@type": "Product" as const,
    identifier: p.id,
    name: p.name,
    category: p.category,
    quantity: {
      "@type": "QuantitativeValue" as const,
      value: p.quantityValue,
      unitText: p.quantityUnit,
    },
    expires: p.expires ?? undefined,
    location: p.location,
  };
}

export function toMealDTO(m: PrismaPlannedMeal) {
  return {
    identifier: m.id,
    date: m.date,
    mealType: m.mealType,
    recipeId: m.recipeId ?? "",
    servings: m.servings,
    assignee: m.assigneeId ?? undefined,
  };
}

export function toShoppingDTO(s: PrismaShoppingItem) {
  return {
    id: s.id,
    name: s.name,
    quantity: s.quantity,
    category: s.category,
    checked: s.checked,
    fromRecipeId: s.fromRecipeId ?? undefined,
  };
}
