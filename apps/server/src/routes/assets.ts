import { pipeline } from "node:stream/promises";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { IMAGE_VARIANT_NAMES, MAX_IMAGE_UPLOAD_BYTES, type ImageVariantName } from "common";
import { prisma } from "../prisma.js";
import { AppError } from "../lib/AppError.js";
import {
  assetInclude,
  createImageAsset,
  deleteAssets,
  isAssetInUse,
  toImageAssetDTO,
} from "../lib/assets.js";
import { getObject } from "../lib/storage.js";
import { routeParam } from "../lib/request.js";
import { requireWriteAuth } from "../middleware/auth.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Every route here is mounted behind requireAuth + requireHousehold, exactly like
// /api/recipes: a browser session cookie or a Bearer access token (personal or
// OAuth/MCP-issued, read scope is enough to view) — and only within the caller's
// active household.
export const assetsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES, files: 1 },
});

// multipart/form-data: `file` (required) and `alt` (optional text).
assetsRouter.post("/", requireWriteAuth, upload.single("file"), async (req, res) => {
  if (!req.file) throw new AppError(400, "An image file is required");
  const alt = typeof req.body?.alt === "string" ? req.body.alt : undefined;
  const asset = await createImageAsset({
    data: req.file.buffer,
    originalName: req.file.originalname,
    alt,
    householdId: req.user!.householdId,
    createdById: req.user!.id,
  });
  res.status(201).json(toImageAssetDTO(asset));
});

async function findHouseholdAsset(id: string, householdId: string) {
  const asset = await prisma.asset.findFirst({
    where: { id, householdId },
    include: assetInclude,
  });
  if (!asset) throw new AppError(404, "Asset not found");
  return asset;
}

assetsRouter.get("/:id", async (req, res) => {
  const id = routeParam(req.params.id, "Asset id");
  res.json(toImageAssetDTO(await findHouseholdAsset(id, req.user!.householdId)));
});

// GET /api/assets/:id/:variant streams one rendition. Same access as the recipe
// it illustrates: <img> tags send the session cookie (same origin), and API/MCP
// clients present their Bearer token. Another household's asset is a 404. Only
// the metadata-stripped variants are reachable; the original upload (which may
// carry EXIF/GPS) is never served.
assetsRouter.get("/:id/:variant", async (req, res) => {
  const id = routeParam(req.params.id, "Asset id");
  const variant = req.params.variant as ImageVariantName;
  if (!UUID.test(id) || !IMAGE_VARIANT_NAMES.includes(variant)) {
    throw new AppError(404, "Image not found");
  }

  const row = await prisma.assetVariant.findFirst({
    where: { assetId: id, name: variant, asset: { householdId: req.user!.householdId } },
  });
  if (!row) throw new AppError(404, "Image not found");

  // A variant's bytes never change for a given asset id, so the browser may keep
  // it indefinitely — but only the browser: `private` keeps shared caches and
  // proxies from storing household photos. The key doubles as a strong validator.
  const etag = `"${row.key}"`;
  res.set({
    "Cache-Control": "private, max-age=31536000, immutable",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  });
  if (req.get("if-none-match") === etag) {
    res.status(304).end();
    return;
  }

  const object = await getObject(row.key);
  if (!object) throw new AppError(404, "Image not found");
  res.type(row.mimeType);
  res.set("Content-Length", String(object.contentLength ?? row.byteSize));
  try {
    await pipeline(object.body, res);
  } catch (err) {
    // Once bytes are flowing the status can't change; a client hanging up or the
    // store dropping mid-stream just ends this response.
    if (!res.headersSent) throw err;
    res.destroy();
  }
});

const assetPatchSchema = z.object({ alt: z.string().max(500) });

assetsRouter.patch("/:id", requireWriteAuth, async (req, res) => {
  const id = routeParam(req.params.id, "Asset id");
  const { alt } = assetPatchSchema.parse(req.body);
  await findHouseholdAsset(id, req.user!.householdId);
  const asset = await prisma.asset.update({
    where: { id },
    data: { alt: alt.trim() },
    include: assetInclude,
  });
  res.json(toImageAssetDTO(asset));
});

// Refuses while something still uses the asset — detach it first (e.g. clear the
// recipe's cover), which also deletes it once it's unreferenced.
assetsRouter.delete("/:id", requireWriteAuth, async (req, res) => {
  const id = routeParam(req.params.id, "Asset id");
  const asset = await findHouseholdAsset(id, req.user!.householdId);
  if (await isAssetInUse(id)) throw new AppError(409, "This image is still in use");
  await deleteAssets([asset]);
  res.json({ ok: true });
});
