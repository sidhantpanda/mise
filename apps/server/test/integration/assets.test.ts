import { readFileSync } from "node:fs";
import request from "supertest";
import sharp from "sharp";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { IMAGE_VARIANT_NAMES } from "common";
import { callMcpTool, toolText } from "../helpers/mcp.js";
import {
  bearer,
  getApp,
  setUpClient,
  withHousehold,
  type SignedUpUser,
} from "../helpers/client.js";

setUpClient();

const { prisma } = await import("../../src/prisma.js");
const { getObject } = await import("../../src/lib/storage.js");
const { pruneOrphanAssets, ORPHAN_ASSET_GRACE_MS } = await import("../../src/lib/assets.js");

async function photo(width = 2000, height = 1500) {
  return sharp({ create: { width, height, channels: 3, background: "#d35400" } })
    .jpeg()
    .toBuffer();
}

async function uploadPhoto(user: SignedUpUser, opts: { alt?: string } = {}) {
  const req = user.agent.post("/api/assets").attach("file", await photo(), "dinner.jpg");
  if (opts.alt) req.field("alt", opts.alt);
  const res = await req.expect(201);
  return res.body;
}

async function storedKeys(assetId: string) {
  const asset = await prisma.asset.findUnique({
    where: { id: assetId },
    include: { variants: true },
  });
  return asset ? [asset.originalKey, ...asset.variants.map((v) => v.key)] : [];
}

describe("POST /api/assets", () => {
  it("stores an uploaded photo with every standard variant", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user, { alt: "Golden roast" });

    expect(asset).toMatchObject({
      kind: "Image",
      width: 2000,
      height: 1500,
      alt: "Golden roast",
      originalName: "dinner.jpg",
    });
    expect(asset.dominantColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(asset.variants.map((v: { name: string }) => v.name)).toEqual(IMAGE_VARIANT_NAMES);
    for (const variant of asset.variants) {
      expect(variant.url).toBe(`/api/assets/${asset.identifier}/${variant.name}`);
      expect(variant.mimeType).toBe("image/webp");
    }

    // The original and each distinct rendition really are in the bucket.
    for (const key of await storedKeys(asset.identifier)) {
      expect(await getObject(key)).not.toBeNull();
    }
  });

  it("rejects a file that isn't a supported image with 415", async () => {
    const user = await withHousehold();
    const res = await user.agent
      .post("/api/assets")
      .attach("file", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "x.svg")
      .expect(415);
    expect(res.body.error).toMatch(/Unsupported image/);
    expect(await prisma.asset.count()).toBe(0);
  });

  it("requires a file", async () => {
    const user = await withHousehold();
    await user.agent.post("/api/assets").field("alt", "nothing").expect(400);
  });

  it("refuses read-only access tokens", async () => {
    const { token } = await bearer({ scopes: ["read"] });
    await request(getApp())
      .post("/api/assets")
      .set("Authorization", `Bearer ${token}`)
      .attach("file", await photo(), "x.jpg")
      .expect(403);
  });

  it("requires authentication", async () => {
    await request(getApp())
      .post("/api/assets")
      .attach("file", await photo(), "x.jpg")
      .expect(401);
  });
});

// Collect a binary body (supertest only buffers text/JSON by default).
function binary(test: request.Test) {
  return test.buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("end", () => cb(null, Buffer.concat(chunks)));
  });
}

describe("GET /api/assets/:id/:variant", () => {
  it("serves variants to the household's session with private, immutable caching", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);

    const res = await binary(user.agent.get(`/api/assets/${asset.identifier}/mobile`)).expect(200);
    expect(res.headers["content-type"]).toBe("image/webp");
    expect(res.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    const meta = await sharp(res.body as Buffer).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 750 });

    await user.agent
      .get(`/api/assets/${asset.identifier}/mobile`)
      .set("If-None-Match", res.headers.etag)
      .expect(304);
  });

  it("serves variants to a read-only access token for the household (API and MCP clients)", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    const { token } = await bearer({
      scopes: ["read"],
      userId: (user.me.user as { id: string }).id,
      householdId: user.household.id as string,
    });

    const res = await binary(
      request(getApp())
        .get(`/api/assets/${asset.identifier}/thumb`)
        .set("Authorization", `Bearer ${token}`),
    ).expect(200);
    expect((await sharp(res.body as Buffer).metadata()).width).toBe(320);
  });

  it("requires authentication, like recipes", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    await request(getApp()).get(`/api/assets/${asset.identifier}/web`).expect(401);
    await request(getApp())
      .get(`/api/assets/${asset.identifier}/web`)
      .set("Authorization", "Bearer not-a-real-token")
      .expect(401);
  });

  it("hides other households' images", async () => {
    const owner = await withHousehold();
    const other = await withHousehold();
    const asset = await uploadPhoto(owner);
    await other.agent.get(`/api/assets/${asset.identifier}/web`).expect(404);
    const { token } = await bearer({ scopes: ["read"] });
    await request(getApp())
      .get(`/api/assets/${asset.identifier}/web`)
      .set("Authorization", `Bearer ${token}`)
      .expect(404);
  });

  it("404s for unknown variants, ids and malformed ids", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    await user.agent.get(`/api/assets/${asset.identifier}/original`).expect(404);
    await user.agent.get(`/api/assets/${crypto.randomUUID()}/web`).expect(404);
    await user.agent.get(`/api/assets/not-a-uuid/web`).expect(404);
  });
});

describe("HEIC uploads", () => {
  it("accepts an iPhone HEIC photo and serves WebP variants", async () => {
    const user = await withHousehold();
    const heic = readFileSync(new URL("../fixtures/rotated.heic", import.meta.url));
    const res = await user.agent
      .post("/api/assets")
      .attach("file", heic, "IMG_0001.HEIC")
      .expect(201);
    expect(res.body).toMatchObject({ width: 600, height: 1200, originalName: "IMG_0001.HEIC" });
    const row = await prisma.asset.findUnique({ where: { id: res.body.identifier } });
    expect(row?.mimeType).toBe("image/heic");

    const web = await binary(user.agent.get(`/api/assets/${res.body.identifier}/web`)).expect(200);
    expect(await sharp(web.body as Buffer).metadata()).toMatchObject({
      format: "webp",
      width: 600,
      height: 1200,
    });
  });
});

describe("asset metadata", () => {
  it("is scoped to the household", async () => {
    const owner = await withHousehold();
    const other = await withHousehold();
    const asset = await uploadPhoto(owner);

    await owner.agent.get(`/api/assets/${asset.identifier}`).expect(200);
    await other.agent.get(`/api/assets/${asset.identifier}`).expect(404);
    await other.agent.patch(`/api/assets/${asset.identifier}`).send({ alt: "x" }).expect(404);
    await other.agent.delete(`/api/assets/${asset.identifier}`).expect(404);
  });

  it("updates alt text", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    const res = await user.agent
      .patch(`/api/assets/${asset.identifier}`)
      .send({ alt: "  Crispy skin  " })
      .expect(200);
    expect(res.body.alt).toBe("Crispy skin");
  });

  it("deletes an unused asset and its objects, but refuses one in use", async () => {
    const user = await withHousehold();
    const unused = await uploadPhoto(user);
    const keys = await storedKeys(unused.identifier);
    await user.agent.delete(`/api/assets/${unused.identifier}`).expect(200);
    for (const key of keys) expect(await getObject(key)).toBeNull();

    const used = await uploadPhoto(user);
    await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", imageAssetId: used.identifier })
      .expect(201);
    await user.agent.delete(`/api/assets/${used.identifier}`).expect(409);
  });
});

describe("recipe cover images", () => {
  it("attaches an uploaded photo and exposes it on the recipe", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);

    const created = await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", image: [], imageAssetId: asset.identifier })
      .expect(201);
    expect(created.body.imageAsset.identifier).toBe(asset.identifier);
    expect(created.body.image).toEqual([
      `http://localhost:3000/api/assets/${asset.identifier}/web`,
    ]);

    const list = await user.agent.get("/api/recipes").expect(200);
    expect(list.body[0].imageAsset.variants).toHaveLength(IMAGE_VARIANT_NAMES.length);
  });

  it("refuses another household's asset", async () => {
    const owner = await withHousehold();
    const other = await withHousehold();
    const asset = await uploadPhoto(owner);

    await other.agent
      .post("/api/recipes")
      .send({ name: "Stolen", imageAssetId: asset.identifier })
      .expect(400);

    const recipe = await other.agent.post("/api/recipes").send({ name: "Mine" }).expect(201);
    await other.agent
      .patch(`/api/recipes/${recipe.body.identifier}`)
      .send({ imageAssetId: asset.identifier })
      .expect(400);
  });

  it("deletes the previous cover when it's replaced or removed", async () => {
    const user = await withHousehold();
    const first = await uploadPhoto(user);
    const second = await uploadPhoto(user);
    const firstKeys = await storedKeys(first.identifier);

    const recipe = await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", imageAssetId: first.identifier })
      .expect(201);
    const id = recipe.body.identifier;

    const replaced = await user.agent
      .patch(`/api/recipes/${id}`)
      .send({ imageAssetId: second.identifier })
      .expect(200);
    expect(replaced.body.imageAsset.identifier).toBe(second.identifier);
    expect(await prisma.asset.findUnique({ where: { id: first.identifier } })).toBeNull();
    for (const key of firstKeys) expect(await getObject(key)).toBeNull();

    const removed = await user.agent
      .patch(`/api/recipes/${id}`)
      .send({ imageAssetId: null, image: ["https://example.com/pie.jpg"] })
      .expect(200);
    expect(removed.body.imageAsset).toBeUndefined();
    expect(removed.body.image).toEqual(["https://example.com/pie.jpg"]);
    expect(await prisma.asset.count()).toBe(0);
  });

  it("keeps the cover when a patch doesn't mention it", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    const recipe = await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", imageAssetId: asset.identifier })
      .expect(201);
    const res = await user.agent
      .patch(`/api/recipes/${recipe.body.identifier}`)
      .send({ description: "Sunday lunch" })
      .expect(200);
    expect(res.body.imageAsset.identifier).toBe(asset.identifier);
  });

  it("never persists a stale imageAsset round-tripped through schemaJson", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    const recipe = await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", imageAssetId: asset.identifier })
      .expect(201);

    // What the edit form does: send the whole DTO back as schemaJson.
    const res = await user.agent
      .patch(`/api/recipes/${recipe.body.identifier}`)
      .send({ name: "Roast", imageAssetId: null, image: [], schemaJson: recipe.body })
      .expect(200);
    expect(res.body.imageAsset).toBeUndefined();
    expect(res.body.image).toEqual([]);
    const row = await prisma.recipe.findUnique({ where: { id: recipe.body.identifier } });
    expect(row?.schemaJson).not.toHaveProperty("imageAsset");
  });

  it("deletes the cover along with the recipe", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    const recipe = await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", imageAssetId: asset.identifier })
      .expect(201);
    await user.agent.delete(`/api/recipes/${recipe.body.identifier}`).expect(200);
    expect(await prisma.asset.count()).toBe(0);
  });
});

describe("pruneOrphanAssets", () => {
  it("removes only unattached uploads older than the grace period", async () => {
    const user = await withHousehold();
    const stale = await uploadPhoto(user);
    const fresh = await uploadPhoto(user);
    const attached = await uploadPhoto(user);
    await user.agent
      .post("/api/recipes")
      .send({ name: "Roast", imageAssetId: attached.identifier })
      .expect(201);

    const old = new Date(Date.now() - ORPHAN_ASSET_GRACE_MS - 60_000);
    await prisma.asset.updateMany({
      where: { id: { in: [stale.identifier, attached.identifier] } },
      data: { createdAt: old },
    });
    const staleKeys = await storedKeys(stale.identifier);

    expect(await pruneOrphanAssets()).toBe(1);
    const remaining = (await prisma.asset.findMany({ select: { id: true } })).map((a) => a.id);
    expect(remaining.sort()).toEqual([fresh.identifier, attached.identifier].sort());
    for (const key of staleKeys) expect(await getObject(key)).toBeNull();
  });
});

describe("recipe export", () => {
  it("drops uploaded photos but keeps public image URLs", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user);
    await user.agent
      .post("/api/recipes")
      .send({ name: "Uploaded Only", imageAssetId: asset.identifier })
      .expect(201);
    await user.agent
      .post("/api/recipes")
      .send({ name: "Linked Only", image: ["https://example.com/linked.jpg"] })
      .expect(201);
    const both = await uploadPhoto(user);
    await user.agent
      .post("/api/recipes")
      .send({
        name: "Both",
        imageAssetId: both.identifier,
        // A client that round-tripped the DTO may have stored an asset URL too.
        image: [
          "https://cdn.example.com/both.jpg",
          `http://localhost:3000/api/assets/${both.identifier}/web`,
        ],
      })
      .expect(201);

    const res = await binary(user.agent.get("/api/recipes/export")).expect(200);
    const files = unzipSync(new Uint8Array(res.body as Buffer));
    const byName = Object.fromEntries(
      Object.values(files).map((data) => {
        const recipe = JSON.parse(strFromU8(data));
        return [recipe.name, recipe];
      }),
    );

    expect(byName["Uploaded Only"].image).toEqual([]);
    expect(byName["Linked Only"].image).toEqual(["https://example.com/linked.jpg"]);
    expect(byName["Both"].image).toEqual(["https://cdn.example.com/both.jpg"]);
    for (const recipe of Object.values(byName)) {
      expect(recipe).not.toHaveProperty("imageAsset");
      expect(JSON.stringify(recipe)).not.toContain("/api/assets/");
    }
  });
});

describe("MCP get_recipe_photo", () => {
  async function connection(user: Awaited<ReturnType<typeof withHousehold>>) {
    const { token } = await bearer({
      scopes: ["read"],
      userId: (user.me.user as { id: string }).id,
      householdId: user.household.id as string,
    });
    return token;
  }

  it("returns the uploaded photo as image content with a read-only token", async () => {
    const user = await withHousehold();
    const asset = await uploadPhoto(user, { alt: "Golden crust" });
    const recipe = await user.agent
      .post("/api/recipes")
      .send({ name: "Pie", imageAssetId: asset.identifier })
      .expect(201);

    const res = await callMcpTool(getApp(), await connection(user), "get_recipe_photo", {
      recipeId: recipe.body.identifier,
      size: "thumb",
    });

    expect(res.result?.isError).toBeFalsy();
    const content = res.result!.content as unknown as (
      { type: "image"; data: string; mimeType: string } | { type: "text"; text: string }
    )[];
    const image = content.find((c) => c.type === "image") as { data: string; mimeType: string };
    expect(image.mimeType).toBe("image/webp");
    const meta = await sharp(Buffer.from(image.data, "base64")).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 320 });
    expect(toolText(res)).toContain('Photo of "Pie" (320×240): Golden crust');
  });

  it("explains when a recipe has only a linked image, or none", async () => {
    const user = await withHousehold();
    const token = await connection(user);
    const linked = await user.agent
      .post("/api/recipes")
      .send({ name: "Linked", image: ["https://example.com/l.jpg"] })
      .expect(201);
    const bare = await user.agent.post("/api/recipes").send({ name: "Bare" }).expect(201);

    const a = await callMcpTool(getApp(), token, "get_recipe_photo", {
      recipeId: linked.body.identifier,
    });
    expect(toolText(a)).toContain("linked at https://example.com/l.jpg");
    const b = await callMcpTool(getApp(), token, "get_recipe_photo", {
      recipeId: bare.body.identifier,
    });
    expect(toolText(b)).toBe('"Bare" has no photo.');
  });

  it("can't reach another household's recipe", async () => {
    const owner = await withHousehold();
    const other = await withHousehold();
    const asset = await uploadPhoto(owner);
    const recipe = await owner.agent
      .post("/api/recipes")
      .send({ name: "Private", imageAssetId: asset.identifier })
      .expect(201);
    const res = await callMcpTool(getApp(), await connection(other), "get_recipe_photo", {
      recipeId: recipe.body.identifier,
    });
    expect(res.result?.isError).toBe(true);
    expect(toolText(res)).toMatch(/no recipe with that id/i);
  });
});
