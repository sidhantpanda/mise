import { randomUUID } from "node:crypto";
import type { Asset, AssetVariant, Prisma } from "@prisma/client";
import { IMAGE_VARIANT_NAMES, type ImageAsset, type ImageVariantName } from "common";
import { prisma } from "../prisma.js";
import { AppError } from "./AppError.js";
import { processImage } from "./images.js";
import { deleteObjects, isStorageEnabled, putObject } from "./storage.js";

// Household-owned uploaded files. An asset is a standalone record; whatever uses
// it (a recipe's cover today) points at it with a nullable FK. Lifecycle:
//
//   upload  → POST /api/assets stores the original + variants and returns the DTO
//   attach  → e.g. PATCH /api/recipes/:id { imageAssetId }
//   release → when a user detaches/replaces it or deletes its owner, the asset is
//             deleted if nothing else references it (releaseAssets)
//   prune   → uploads that were never attached (an abandoned form) are swept
//             after a grace period (pruneOrphanAssets)

export const assetInclude = { variants: true } satisfies Prisma.AssetInclude;

export type AssetWithVariants = Asset & { variants: AssetVariant[] };

// Every relation that can hold an asset. A model that starts using assets must
// be added here, or its assets would be garbage-collected out from under it.
const ASSET_REFERENCES: ((ids: string[]) => Promise<(string | null)[]>)[] = [
  async (ids) =>
    (
      await prisma.recipe.findMany({
        where: { imageAssetId: { in: ids } },
        select: { imageAssetId: true },
      })
    ).map((r) => r.imageAssetId),
];

async function referencedAssetIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const results = await Promise.all(ASSET_REFERENCES.map((find) => find(ids)));
  return new Set(results.flat().filter((id): id is string => id !== null));
}

export function assetVariantPath(assetId: string, variant: ImageVariantName): string {
  return `/api/assets/${assetId}/${variant}`;
}

// Matches the path of any uploaded-image URL (this instance's or another Mise's),
// absolute or relative.
const ASSET_URL_PATH = /^\/api\/assets\/[0-9a-f-]{36}\/[a-z]+\/?$/i;

/** Whether `url` points at an uploaded image rather than a public image URL. */
export function isUploadedAssetUrl(url: string): boolean {
  try {
    return ASSET_URL_PATH.test(new URL(url, "http://relative.invalid").pathname);
  } catch {
    return false;
  }
}

const variantOrder = (name: string) => IMAGE_VARIANT_NAMES.indexOf(name as ImageVariantName);

export function toImageAssetDTO(asset: AssetWithVariants): ImageAsset {
  return {
    identifier: asset.id,
    kind: "Image",
    width: asset.width,
    height: asset.height,
    ...(asset.dominantColor ? { dominantColor: asset.dominantColor } : {}),
    alt: asset.alt,
    originalName: asset.originalName,
    createdAt: asset.createdAt.toISOString(),
    variants: [...asset.variants]
      .filter((v) => variantOrder(v.name) !== -1)
      .sort((a, b) => variantOrder(a.name) - variantOrder(b.name))
      .map((v) => ({
        name: v.name as ImageVariantName,
        url: assetVariantPath(asset.id, v.name as ImageVariantName),
        width: v.width,
        height: v.height,
        mimeType: v.mimeType,
        byteSize: v.byteSize,
      })),
  };
}

function assertStorage() {
  if (!isStorageEnabled()) {
    throw new AppError(503, "Image uploads are not available: object storage is not configured");
  }
}

function keyPrefix(householdId: string, assetId: string) {
  return `assets/${householdId}/${assetId}`;
}

// Strip any path a browser may send and cap the length; purely informational.
function cleanFilename(name: string | undefined) {
  return (name ?? "").split(/[\\/]/).pop()!.slice(0, 255);
}

export async function createImageAsset(params: {
  data: Buffer;
  originalName?: string;
  alt?: string;
  householdId: string;
  createdById: string;
}): Promise<AssetWithVariants> {
  assertStorage();
  const image = await processImage(params.data);

  const id = randomUUID();
  const prefix = keyPrefix(params.householdId, id);
  const originalKey = `${prefix}/original`;

  // Variants that share a rendition (see processImage) share one object.
  const objects = new Map<Buffer, string>();
  for (const variant of image.variants) {
    if (!objects.has(variant.data)) objects.set(variant.data, `${prefix}/w${variant.width}.webp`);
  }

  const written: string[] = [];
  try {
    await putObject(originalKey, params.data, image.mimeType);
    written.push(originalKey);
    await Promise.all(
      [...objects].map(async ([data, key]) => {
        await putObject(key, data, "image/webp");
        written.push(key);
      }),
    );

    return await prisma.asset.create({
      data: {
        id,
        householdId: params.householdId,
        createdById: params.createdById,
        kind: "Image",
        originalKey,
        originalName: cleanFilename(params.originalName),
        mimeType: image.mimeType,
        byteSize: params.data.length,
        width: image.width,
        height: image.height,
        dominantColor: image.dominantColor,
        alt: params.alt?.trim().slice(0, 500) ?? "",
        variants: {
          create: image.variants.map((v) => ({
            name: v.name,
            key: objects.get(v.data)!,
            mimeType: v.mimeType,
            width: v.width,
            height: v.height,
            byteSize: v.data.length,
          })),
        },
      },
      include: assetInclude,
    });
  } catch (err) {
    // Don't leave unreachable objects behind when a write half-succeeded.
    await deleteObjects(written).catch((cleanupErr) =>
      console.warn("Could not clean up objects of a failed upload:", cleanupErr),
    );
    throw err;
  }
}

/** Throws 400 unless `assetId` is an image asset owned by `householdId`. */
export async function assertImageAssetInHousehold(assetId: string, householdId: string) {
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, householdId, kind: "Image" },
    select: { id: true },
  });
  if (!asset) throw new AppError(400, "Image not found in this household");
}

/**
 * Deletes assets (rows, then objects). Object deletion is best-effort: a failure
 * leaves unreachable bytes in the bucket but never resurrects the asset.
 */
export async function deleteAssets(assets: AssetWithVariants[]): Promise<void> {
  if (assets.length === 0) return;
  await prisma.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  const keys = assets.flatMap((a) => [a.originalKey, ...a.variants.map((v) => v.key)]);
  try {
    await deleteObjects(keys);
  } catch (err) {
    console.warn("Could not delete asset objects from storage:", err);
  }
}

/**
 * Called when something stops using these assets (detached, replaced, or its
 * owner deleted): deletes each one that nothing references any more.
 */
export async function releaseAssets(ids: (string | null | undefined)[]): Promise<void> {
  const candidates = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (candidates.length === 0) return;
  const referenced = await referencedAssetIds(candidates);
  const unreferenced = candidates.filter((id) => !referenced.has(id));
  if (unreferenced.length === 0) return;
  const assets = await prisma.asset.findMany({
    where: { id: { in: unreferenced } },
    include: assetInclude,
  });
  await deleteAssets(assets);
}

/** Grace period before an upload that was never attached is swept. */
export const ORPHAN_ASSET_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes unreferenced assets older than the grace period — uploads whose form
 * was abandoned. Returns how many were removed.
 */
export async function pruneOrphanAssets(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ORPHAN_ASSET_GRACE_MS);
  let removed = 0;
  // Keyset pagination on id (not a Prisma cursor, which yields nothing once the
  // cursor row itself has been deleted — as it is here, routinely).
  let lastId: string | undefined;
  for (;;) {
    const batch = await prisma.asset.findMany({
      where: { createdAt: { lt: cutoff }, ...(lastId ? { id: { gt: lastId } } : {}) },
      include: assetInclude,
      orderBy: { id: "asc" },
      take: 200,
    });
    if (batch.length === 0) return removed;
    lastId = batch[batch.length - 1].id;
    const referenced = await referencedAssetIds(batch.map((a) => a.id));
    const orphans = batch.filter((a) => !referenced.has(a.id));
    await deleteAssets(orphans);
    removed += orphans.length;
  }
}

export async function isAssetInUse(id: string): Promise<boolean> {
  return (await referencedAssetIds([id])).has(id);
}
