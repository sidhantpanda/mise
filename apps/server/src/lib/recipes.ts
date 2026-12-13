import type { Prisma } from "@prisma/client";
import {
  isRecord,
  schemaUrlOf,
  normalizeRecipeInstructions,
  recipeInputSchema,
  type ParsedRecipeInput,
} from "common";
import { prisma } from "../prisma.js";
import { AppError } from "./AppError.js";
import { toRecipeDTO } from "./mappers.js";
import { indexRecipe } from "./recipeSearch.js";
import { assertImageAssetInHousehold, assetInclude } from "./assets.js";
import { findRecipeJsonLd } from "common";

type RecipeInput = ParsedRecipeInput;

// Loaded with every recipe: the author's current display name (resolved from
// their user id) and the uploaded cover image with its variants.
export const recipeInclude = {
  createdBy: { select: { displayName: true } },
  imageAsset: { include: assetInclude },
} satisfies Prisma.RecipeInclude;

// Normalize an arbitrary request body into the shape recipeInputSchema expects.
// Accepts an explicit `schemaJson` field, a bare Schema.org Recipe node, or a
// document that embeds one (e.g. an `@graph`), and always carries the resolved
// JSON-LD forward as `schemaJson`.
export function recipeBody(body: unknown) {
  const explicitSchemaJson = isRecord(body) && body.schemaJson ? body.schemaJson : undefined;
  const foundRecipe = findRecipeJsonLd(body);
  const schemaJson = explicitSchemaJson ?? foundRecipe;
  const source = explicitSchemaJson ? body : (foundRecipe ?? body);
  return { ...(isRecord(source) ? source : {}), schemaJson };
}

function definedEntries(value: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function schemaJsonFor(input: RecipeInput) {
  if (input.schemaJson === undefined) return undefined;
  // The web form round-trips the whole Recipe DTO as schemaJson; drop the
  // API-only asset fields so a stale copy is never persisted (the real link is
  // the imageAssetId column).
  const {
    imageAsset: _imageAsset,
    imageAssetId: _imageAssetId,
    addedBy: _addedBy,
    ...base
  } = isRecord(input.schemaJson) ? input.schemaJson : {};
  const json = definedEntries({
    ...base,
    "@context": base["@context"] ?? "https://schema.org",
    "@type": base["@type"] ?? "Recipe",
    name: input.name,
    description: input.description,
    image: input.image,
    prepTime: input.prepTime,
    cookTime: input.cookTime,
    performTime: input.performTime,
    totalTime: input.totalTime,
    cookingMethod: input.cookingMethod,
    recipeYield: input.recipeYield,
    yield: input.yield,
    recipeCategory: input.recipeCategory,
    recipeCuisine: input.recipeCuisine,
    keywords: input.keywords,
    suitableForDiet: input.suitableForDiet,
    recipeIngredient: input.recipeIngredient,
    recipeInstructions:
      input.recipeInstructions === undefined
        ? undefined
        : normalizeRecipeInstructions(input.recipeInstructions),
    estimatedCost: input.estimatedCost,
    supply: input.supply,
    tool: input.tool,
    nutrition: input.nutrition ?? undefined,
    aggregateRating: input.aggregateRating ?? undefined,
  });

  return applyLinkFields(json, base, input);
}

/**
 * Brings a stored JSON-LD document's chef, video and source in step with the
 * input, mutating and returning `json`. The DTO falls back to the stored JSON-LD
 * for recipes saved before these had columns, so every write that changes one —
 * with or without a full schemaJson — must update it here too, or a removed link
 * would reappear.
 */
export function applyLinkFields(
  json: Record<string, unknown>,
  base: Record<string, unknown>,
  input: RecipeInput,
) {
  if (input.author !== undefined) {
    if (input.author.name) {
      json.author = definedEntries({
        "@type": "Person",
        name: input.author.name,
        url: input.author.url || undefined,
      });
    } else delete json.author;
  }
  if (input.video !== undefined) {
    if (input.video === null) delete json.video;
    // Keep an imported VideoObject (name, duration, …) while it still points at
    // the same video; a new URL replaces it.
    else if (schemaUrlOf(base.video) !== input.video) json.video = input.video;
  }
  if (input.isBasedOn !== undefined) {
    delete json.url;
    if (input.isBasedOn === null) delete json.isBasedOn;
    else json.isBasedOn = input.isBasedOn;
  }
  return json;
}

/** Whether the input changes the chef, video or source. */
export function touchesLinkFields(input: RecipeInput) {
  return input.author !== undefined || input.video !== undefined || input.isBasedOn !== undefined;
}

// Where the original recipe lives: an explicit isBasedOn wins over a page `url`
// (what imported JSON-LD from a recipe site carries). undefined = unchanged.
function sourceUrlFor(input: RecipeInput): string | undefined {
  const link = input.isBasedOn !== undefined ? input.isBasedOn : input.url;
  return link === undefined ? undefined : (link ?? "");
}

export function toColumns(input: RecipeInput): Prisma.RecipeUncheckedUpdateInput {
  const data: Prisma.RecipeUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (input.image !== undefined) data.image = input.image;
  if (input.imageAssetId !== undefined) data.imageAssetId = input.imageAssetId;
  if (input.author !== undefined) {
    data.authorName = input.author.name;
    data.authorUrl = input.author.name ? input.author.url : "";
  }
  if (input.video !== undefined) data.videoUrl = input.video ?? "";
  const sourceUrl = sourceUrlFor(input);
  if (sourceUrl !== undefined) data.sourceUrl = sourceUrl;
  if (input.prepTime !== undefined) data.prepTime = input.prepTime;
  if (input.cookTime !== undefined) data.cookTime = input.cookTime;
  if (input.performTime !== undefined) data.performTime = input.performTime;
  if (input.totalTime !== undefined) data.totalTime = input.totalTime;
  if (input.cookingMethod !== undefined) data.cookingMethod = input.cookingMethod;
  if (input.recipeYield !== undefined) data.recipeYield = input.recipeYield;
  if (input.yield !== undefined) data.howToYield = input.yield as Prisma.InputJsonValue;
  if (input.recipeCategory !== undefined) data.recipeCategory = input.recipeCategory;
  if (input.recipeCuisine !== undefined) data.recipeCuisine = input.recipeCuisine;
  if (input.keywords !== undefined) data.keywords = input.keywords;
  if (input.suitableForDiet !== undefined) data.suitableForDiet = input.suitableForDiet;
  if (input.recipeIngredient !== undefined) data.recipeIngredient = input.recipeIngredient;
  if (input.recipeInstructions !== undefined)
    data.recipeInstructions = normalizeRecipeInstructions(
      input.recipeInstructions,
    ) as Prisma.InputJsonValue;
  if (input.estimatedCost !== undefined)
    data.estimatedCost = input.estimatedCost as Prisma.InputJsonValue;
  if (input.supply !== undefined) data.supply = input.supply as Prisma.InputJsonValue;
  if (input.tool !== undefined) data.tool = input.tool as Prisma.InputJsonValue;
  if (input.nutrition !== undefined)
    data.nutrition = (input.nutrition ?? undefined) as Prisma.InputJsonValue | undefined;
  const schemaJson = schemaJsonFor(input);
  if (schemaJson !== undefined) data.schemaJson = schemaJson as Prisma.InputJsonValue;
  if (input.aggregateRating !== undefined) {
    data.ratingValue = input.aggregateRating?.ratingValue ?? null;
    data.ratingCount = input.aggregateRating?.ratingCount ?? null;
  }
  return data;
}

// Create a recipe from an arbitrary body (JSON-LD or the flat recipe shape) for a
// given household + author. Shared by the REST route and the MCP `create_recipe`
// tool so both accept exactly the same inputs. Throws AppError(400) when the body
// has no usable recipe name.
export async function createRecipe(params: {
  body: unknown;
  householdId: string;
  createdById: string;
}) {
  const input = recipeInputSchema.parse(recipeBody(params.body));
  if (!input.name) throw new AppError(400, "Recipe name is required");
  if (input.imageAssetId) await assertImageAssetInHousehold(input.imageAssetId, params.householdId);
  const recipe = await prisma.recipe.create({
    data: {
      ...(toColumns(input) as Prisma.RecipeUncheckedCreateInput),
      householdId: params.householdId,
      createdById: params.createdById,
      datePublished: new Date().toISOString().slice(0, 10),
      name: input.name,
    },
    include: recipeInclude,
  });
  await indexRecipe(recipe);
  return toRecipeDTO(recipe);
}
