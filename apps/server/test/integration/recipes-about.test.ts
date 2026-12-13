import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  bearer,
  getApp,
  setUpClient,
  withHousehold,
  type SignedUpUser,
} from "../helpers/client.js";
import { makeRecipe } from "../helpers/factories.js";
import { callMcpTool, toolJson, toolText } from "../helpers/mcp.js";

setUpClient();

const { prisma } = await import("../../src/prisma.js");

// Shaped like a real-world JSON-LD export of a YouTube recipe: the chef as a
// Person with a channel link, a VideoObject, and the source in isBasedOn.
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Chicken Dum Biryani",
  author: { "@type": "Person", name: "Test Chef", url: "https://www.youtube.com/@testchef" },
  isBasedOn: "https://www.youtube.com/watch?v=abc123",
  video: {
    "@type": "VideoObject",
    name: "Chicken Dum Biryani by Test Chef",
    url: "https://www.youtube.com/watch?v=abc123",
    embedUrl: "https://www.youtube.com/embed/abc123",
    duration: "PT14M34S",
    uploadDate: "2025-06-28",
  },
  recipeIngredient: ["1 kg chicken"],
  recipeInstructions: [
    {
      "@type": "HowToStep",
      name: "Grind",
      text: "Grind the cardamom.",
      url: "https://www.youtube.com/watch?v=abc123&t=178s",
    },
    { "@type": "HowToStep", text: "Cook it.", url: "javascript:alert(1)" },
  ],
};

async function importRecipe(user: SignedUpUser) {
  const res = await user.agent
    .post("/api/recipes/upload")
    .attach("file", Buffer.from(JSON.stringify(jsonLd)), "biryani.jsonld")
    .expect(201);
  return res.body.created[0];
}

const userId = (user: SignedUpUser) => (user.me.user as { id: string }).id;

describe("recipe chef, video and source", () => {
  it("imports them from JSON-LD, separate from who added the recipe", async () => {
    const user = await withHousehold();
    const recipe = await importRecipe(user);

    expect(recipe.author).toEqual({
      "@type": "Person",
      name: "Test Chef",
      url: "https://www.youtube.com/@testchef",
    });
    expect(recipe.addedBy).toEqual({ identifier: userId(user), name: "Test User" });
    expect(recipe.video).toEqual({
      "@type": "VideoObject",
      url: "https://www.youtube.com/watch?v=abc123",
      name: "Chicken Dum Biryani by Test Chef",
      duration: "PT14M34S",
      embedUrl: "https://www.youtube.com/embed/abc123",
    });
    expect(recipe.isBasedOn).toBe("https://www.youtube.com/watch?v=abc123");
  });

  it("keeps each step's video timestamp link, dropping unsafe ones", async () => {
    const user = await withHousehold();
    const recipe = await importRecipe(user);
    expect(recipe.recipeInstructions).toEqual([
      {
        "@type": "HowToStep",
        name: "Grind",
        text: "Grind the cardamom.",
        url: "https://www.youtube.com/watch?v=abc123&t=178s",
      },
      { "@type": "HowToStep", text: "Cook it." },
    ]);
  });

  it("takes a recipe page's own url as the source when there's no isBasedOn", async () => {
    const user = await withHousehold();
    const res = await user.agent
      .post("/api/recipes")
      .send({ "@type": "Recipe", name: "From a site", url: "https://example.com/pie" })
      .expect(201);
    expect(res.body.isBasedOn).toBe("https://example.com/pie");
  });

  it("saves and clears them the way the edit form does", async () => {
    const user = await withHousehold();
    const created = await user.agent
      .post("/api/recipes")
      .send({
        name: "Soup",
        author: { name: "Ada", url: "https://ada.example" },
        video: "https://vimeo.com/1",
        isBasedOn: "https://example.com/soup",
      })
      .expect(201);
    expect(created.body).toMatchObject({
      author: { name: "Ada", url: "https://ada.example" },
      video: { url: "https://vimeo.com/1" },
      isBasedOn: "https://example.com/soup",
    });

    // The form sends the whole DTO back as schemaJson plus explicit removals.
    const id = created.body.identifier;
    const cleared = await user.agent
      .patch(`/api/recipes/${id}`)
      .send({
        name: "Soup",
        author: { name: "", url: "" },
        video: null,
        isBasedOn: null,
        schemaJson: created.body,
      })
      .expect(200);
    for (const key of ["author", "video", "isBasedOn"]) {
      expect(cleared.body).not.toHaveProperty(key);
    }
    expect(cleared.body.addedBy.identifier).toBe(userId(user));

    const fetched = await user.agent.get(`/api/recipes/${id}`).expect(200);
    expect(fetched.body).not.toHaveProperty("video");
    const row = await prisma.recipe.findUnique({ where: { id } });
    expect(row?.schemaJson).not.toHaveProperty("video");
    expect(row?.schemaJson).not.toHaveProperty("author");
    expect(row?.schemaJson).not.toHaveProperty("addedBy");
  });

  it("removes an older recipe's links even when a patch doesn't resend schemaJson", async () => {
    const user = await withHousehold();
    // Saved before these had columns: the links only exist in the stored JSON-LD.
    const legacy = await makeRecipe(user.household.id as string, {
      name: "Legacy",
      authorName: "Test Chef",
      schemaJson: jsonLd,
    });
    const before = await user.agent.get(`/api/recipes/${legacy.id}`).expect(200);
    expect(before.body.video.url).toBe("https://www.youtube.com/watch?v=abc123");
    expect(before.body.author.url).toBe("https://www.youtube.com/@testchef");

    const after = await user.agent
      .patch(`/api/recipes/${legacy.id}`)
      .send({ video: null, isBasedOn: null, author: { name: "Test Chef", url: "" } })
      .expect(200);
    expect(after.body).not.toHaveProperty("video");
    expect(after.body).not.toHaveProperty("isBasedOn");
    expect(after.body.author).toEqual({ "@type": "Person", name: "Test Chef" });
  });

  it("replacing the video drops the old VideoObject's details", async () => {
    const user = await withHousehold();
    const recipe = await importRecipe(user);
    const res = await user.agent
      .patch(`/api/recipes/${recipe.identifier}`)
      .send({ video: "https://vimeo.com/2" })
      .expect(200);
    expect(res.body.video).toEqual({ "@type": "VideoObject", url: "https://vimeo.com/2" });
  });

  it("ignores links that aren't http(s)", async () => {
    const user = await withHousehold();
    const recipe = await importRecipe(user);
    const res = await user.agent
      .patch(`/api/recipes/${recipe.identifier}`)
      .send({ video: "javascript:alert(1)", isBasedOn: "data:text/html,x" })
      .expect(200);
    expect(res.body.video.url).toBe("https://www.youtube.com/watch?v=abc123");
    expect(res.body.isBasedOn).toBe("https://www.youtube.com/watch?v=abc123");
  });

  it("exports the chef, video and source but not who added it", async () => {
    const user = await withHousehold();
    await importRecipe(user);
    const res = await user.agent
      .get("/api/recipes/export")
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const [file] = Object.values(unzipSync(new Uint8Array(res.body as Buffer)));
    const exported = JSON.parse(strFromU8(file));

    expect(exported.author).toEqual(jsonLd.author);
    expect(exported.video.url).toBe(jsonLd.video.url);
    expect(exported.isBasedOn).toBe(jsonLd.isBasedOn);
    expect(exported).not.toHaveProperty("addedBy");

    // And it round-trips into another household with the chef intact.
    const other = await withHousehold();
    const reimported = await other.agent
      .post("/api/recipes/upload")
      .attach("file", Buffer.from(JSON.stringify(exported)), "r.json")
      .expect(201);
    expect(reimported.body.created[0].author.name).toBe("Test Chef");
    expect(reimported.body.created[0].addedBy.identifier).toBe(userId(other));
  });
});

describe("MCP create_recipe", () => {
  it("accepts the chef's link, a video and the source", async () => {
    const { token } = await bearer({ scopes: ["read", "write"] });
    const res = await callMcpTool(getApp(), token, "create_recipe", {
      name: "MCP Biryani",
      author: "Test Chef",
      authorUrl: "https://www.youtube.com/@testchef",
      video: "https://www.youtube.com/watch?v=abc123",
      sourceUrl: "https://example.com/biryani",
    });
    expect(res.result?.isError).toBeFalsy();
    const id = toolText(res).match(/recipe id ([0-9a-f-]+)/)![1];

    const got = await callMcpTool(getApp(), token, "get_recipe", { recipeId: id });
    const dto = toolJson<Record<string, unknown>>(got);
    expect(dto.author).toEqual({
      "@type": "Person",
      name: "Test Chef",
      url: "https://www.youtube.com/@testchef",
    });
    expect(dto.video).toEqual({
      "@type": "VideoObject",
      url: "https://www.youtube.com/watch?v=abc123",
    });
    expect(dto.isBasedOn).toBe("https://example.com/biryani");
  });
});
