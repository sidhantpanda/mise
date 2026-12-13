import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Recipe } from "common";
import { server } from "../../test/msw/handlers";
import { makeRecipeFixture } from "../../test/fixtures/recipe";
import { makeImageAssetFixture } from "../../test/fixtures/image-asset";
import { RecipeForm } from "./recipe-form";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function renderForm(recipe?: Recipe, onCancel?: () => void) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  const onSaved = vi.fn();
  render(<RecipeForm recipe={recipe} onSaved={onSaved} onCancel={onCancel} />, {
    wrapper: Wrapper,
  });
  return { onSaved };
}

function capturePatch() {
  const seen: { body?: Record<string, unknown> } = {};
  server.use(
    http.patch("/api/recipes/:id", async ({ request }) => {
      seen.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(makeRecipeFixture());
    }),
  );
  return seen;
}

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  server.use(http.get("/api/auth/me", () => HttpResponse.json(null, { status: 401 })));
});

describe("RecipeForm cover image", () => {
  it("keeps an uploaded cover on save", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(makeRecipeFixture({ imageAsset: makeImageAssetFixture() }));

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({ imageAssetId: "a1", image: [] });
  });

  it("opens a recipe with only an image URL in URL mode", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(makeRecipeFixture({ image: ["https://example.test/pie.jpg"] }));

    expect(screen.getByLabelText("Cover image URL")).toHaveValue("https://example.test/pie.jpg");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({
      imageAssetId: null,
      image: ["https://example.test/pie.jpg"],
    });
  });

  it("switching to a URL detaches the uploaded cover", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(makeRecipeFixture({ imageAsset: makeImageAssetFixture() }));

    await user.click(screen.getByRole("button", { name: /Use an image URL instead/ }));
    await user.type(screen.getByLabelText("Cover image URL"), "https://example.test/new.jpg");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({
      imageAssetId: null,
      image: ["https://example.test/new.jpg"],
    });
  });

  it("removing the uploaded cover saves without one", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(makeRecipeFixture({ imageAsset: makeImageAssetFixture() }));

    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({ imageAssetId: null, image: [] });
  });

  it("sends an uploaded photo with a new recipe", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }),
    );
    let created: Record<string, unknown> | undefined;
    server.use(
      http.post("/api/assets", () =>
        HttpResponse.json(makeImageAssetFixture({ identifier: "fresh" }), { status: 201 }),
      ),
      http.post("/api/recipes", async ({ request }) => {
        created = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeRecipeFixture(), { status: 201 });
      }),
    );
    renderForm();

    await user.type(screen.getByLabelText("Name"), "Roast chicken");
    await user.upload(
      screen.getByLabelText("Cover photo"),
      new File([new Uint8Array(10)], "roast.jpg", { type: "image/jpeg" }),
    );
    await screen.findByRole("button", { name: /Replace/ });
    await user.click(screen.getByRole("button", { name: "Add recipe" }));

    await waitFor(() => expect(created).toBeDefined());
    expect(created).toMatchObject({ name: "Roast chicken", imageAssetId: "fresh", image: [] });
    vi.unstubAllGlobals();
  });
});

function captureCreate() {
  const seen: { body?: Record<string, unknown> } = {};
  server.use(
    http.post("/api/recipes", async ({ request }) => {
      seen.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(makeRecipeFixture(), { status: 201 });
    }),
  );
  return seen;
}

function stubClipboard(text: string | Error) {
  const readText =
    text instanceof Error ? vi.fn().mockRejectedValue(text) : vi.fn().mockResolvedValue(text);
  Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true });
}

describe("RecipeForm editing", () => {
  it("adds and removes ingredients and steps", async () => {
    const user = userEvent.setup();
    const seen = captureCreate();
    renderForm();

    await user.type(screen.getByLabelText("Name"), "Soup");
    await user.type(screen.getByPlaceholderText("e.g. 2 cloves garlic, minced"), "Leeks");
    await user.click(screen.getByRole("button", { name: /Add ingredient/ }));
    await user.click(screen.getByRole("button", { name: /Add ingredient/ }));
    const ingredients = screen.getAllByPlaceholderText("e.g. 2 cloves garlic, minced");
    await user.type(ingredients[1], "Potatoes");
    await user.type(ingredients[2], "Stock");
    await user.click(screen.getByRole("button", { name: "Remove ingredients 2" }));

    await user.type(screen.getByPlaceholderText("Step-by-step instructions"), "Sweat leeks.");
    await user.click(screen.getByRole("button", { name: /Add method/ }));
    await user.type(screen.getAllByPlaceholderText("Step-by-step instructions")[1], "Blend.");
    await user.click(screen.getByRole("button", { name: /Add method/ }));
    await user.click(screen.getByRole("button", { name: "Remove method 3" }));

    await user.click(screen.getByRole("button", { name: "Add recipe" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({
      name: "Soup",
      recipeIngredient: ["Leeks", "Stock"],
      recipeInstructions: [
        { "@type": "HowToStep", text: "Sweat leeks." },
        { "@type": "HowToStep", text: "Blend." },
      ],
      prepTime: "PT15M",
      cookTime: "PT30M",
      totalTime: "PT45M",
    });
  });

  it("keeps one empty row when the last step is removed", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByPlaceholderText("Step-by-step instructions"), "Only step");
    await user.click(screen.getByRole("button", { name: "Remove method 1" }));
    expect(screen.getByPlaceholderText("Step-by-step instructions")).toHaveValue("");
  });

  it("refuses to save without a name", async () => {
    const user = userEvent.setup();
    const seen = captureCreate();
    renderForm();
    await user.click(screen.getByRole("button", { name: "Add recipe" }));
    expect(toast.error).toHaveBeenCalledWith("Recipe needs a name");
    expect(seen.body).toBeUndefined();
  });

  it("reports a failed save", async () => {
    const user = userEvent.setup();
    server.use(http.post("/api/recipes", () => HttpResponse.json({}, { status: 500 })));
    renderForm();
    await user.type(screen.getByLabelText("Name"), "Soup");
    await user.click(screen.getByRole("button", { name: "Add recipe" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't save recipe. Please try again."),
    );
  });

  it("calls onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderForm(undefined, onCancel);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("RecipeForm clipboard import", () => {
  it("fills the form from a JSON-LD @graph, including sections and a linked image", async () => {
    const user = userEvent.setup();
    const seen = captureCreate();
    stubClipboard(
      JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebPage", name: "Not this" },
          {
            "@type": ["Recipe"],
            name: "Imported Pie",
            description: "Flaky.",
            image: ["https://example.test/pie.jpg"],
            prepTime: "PT1H5M",
            cookTime: "PT40M",
            recipeYield: "8 slices",
            recipeCategory: "Dessert",
            recipeCuisine: "British",
            keywords: ["baking", "fruit"],
            recipeIngredient: ["Flour", "Apples"],
            recipeInstructions: [
              {
                "@type": "HowToSection",
                name: "Pastry",
                itemListElement: [{ "@type": "HowToStep", text: "Rub in butter." }],
              },
              { "@type": "HowToStep", name: "Bake", text: "Bake until golden." },
              "Cool.",
            ],
          },
        ],
      }),
    );
    renderForm();

    await user.click(screen.getByRole("button", { name: /Paste JSON-LD/ }));

    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("Imported Pie"));
    expect(toast.success).toHaveBeenCalled();
    expect(screen.getByLabelText("Cover image URL")).toHaveValue("https://example.test/pie.jpg");
    expect(screen.getByLabelText("Prep (min)")).toHaveValue(65);
    expect(screen.getByLabelText("Tags (comma-separated)")).toHaveValue("baking, fruit");

    await user.click(screen.getByRole("button", { name: "Add recipe" }));
    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({
      name: "Imported Pie",
      image: ["https://example.test/pie.jpg"],
      imageAssetId: null,
      recipeYield: "8 slices",
      recipeIngredient: ["Flour", "Apples"],
      recipeInstructions: [
        {
          "@type": "HowToSection",
          name: "Pastry",
          itemListElement: [{ "@type": "HowToStep", text: "Rub in butter." }],
        },
        { "@type": "HowToStep", name: "Bake", text: "Bake until golden." },
        { "@type": "HowToStep", text: "Cool." },
      ],
    });
  });

  it("keeps an uploaded photo when the JSON-LD has no image", async () => {
    const user = userEvent.setup();
    stubClipboard(JSON.stringify([{ "@type": "Recipe", name: "Plain", keywords: "quick" }]));
    renderForm(makeRecipeFixture({ imageAsset: makeImageAssetFixture() }));

    await user.click(screen.getByRole("button", { name: /Paste JSON-LD/ }));

    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("Plain"));
    expect(screen.getByRole("img", { name: "Cover photo preview" })).toBeInTheDocument();
    expect(screen.getByLabelText("Tags (comma-separated)")).toHaveValue("quick");
  });

  it.each([
    ["unreadable clipboard", new Error("denied")],
    ["invalid JSON", "not json"],
    ["a non-object", "42"],
  ])("reports %s", async (_label, contents) => {
    const user = userEvent.setup();
    stubClipboard(contents);
    renderForm();
    await user.click(screen.getByRole("button", { name: /Paste JSON-LD/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't read JSON-LD from clipboard"),
    );
  });
});

describe("RecipeForm About fields", () => {
  it("prefills the chef, video and source and saves edits", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(
      makeRecipeFixture({
        author: { "@type": "Person", name: "Test Chef", url: "https://youtube.com/@chef" },
        video: { "@type": "VideoObject", url: "https://youtube.com/watch?v=1" },
        isBasedOn: "https://example.com/original",
      }),
    );

    expect(screen.getByLabelText("Chef")).toHaveValue("Test Chef");
    expect(screen.getByLabelText("Chef link")).toHaveValue("https://youtube.com/@chef");
    expect(screen.getByLabelText("Video link")).toHaveValue("https://youtube.com/watch?v=1");
    expect(screen.getByLabelText("Original recipe link")).toHaveValue(
      "https://example.com/original",
    );

    await user.clear(screen.getByLabelText("Video link"));
    await user.type(screen.getByLabelText("Video link"), "https://vimeo.com/2");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({
      author: { name: "Test Chef", url: "https://youtube.com/@chef" },
      video: "https://vimeo.com/2",
      isBasedOn: "https://example.com/original",
    });
  });

  it("sends removals for cleared fields, and drops the chef link with the chef", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(
      makeRecipeFixture({
        author: { "@type": "Person", name: "Test Chef", url: "https://youtube.com/@chef" },
        video: { "@type": "VideoObject", url: "https://youtube.com/watch?v=1" },
      }),
    );

    await user.clear(screen.getByLabelText("Chef"));
    expect(screen.getByLabelText("Chef link")).toBeDisabled();
    await user.clear(screen.getByLabelText("Video link"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({
      author: { name: "", url: "" },
      video: null,
      isBasedOn: null,
    });
  });

  it("refuses a link that isn't a web address", async () => {
    const user = userEvent.setup();
    const seen = captureCreate();
    renderForm();
    await user.type(screen.getByLabelText("Name"), "Soup");
    await user.type(screen.getByLabelText("Video link"), "javascript:alert(1)");
    await user.click(screen.getByRole("button", { name: "Add recipe" }));

    expect(toast.error).toHaveBeenCalledWith(
      "Video link must be a web address starting with http:// or https://",
    );
    expect(seen.body).toBeUndefined();
  });

  it("fills them from pasted JSON-LD", async () => {
    const user = userEvent.setup();
    stubClipboard(
      JSON.stringify({
        "@type": "Recipe",
        name: "Biryani",
        author: { "@type": "Person", name: "Test Chef", url: "https://youtube.com/@chef" },
        video: { "@type": "VideoObject", url: "https://youtube.com/watch?v=1" },
        url: "https://example.com/biryani",
      }),
    );
    renderForm();

    await user.click(screen.getByRole("button", { name: /Paste JSON-LD/ }));

    await waitFor(() => expect(screen.getByLabelText("Chef")).toHaveValue("Test Chef"));
    expect(screen.getByLabelText("Chef link")).toHaveValue("https://youtube.com/@chef");
    expect(screen.getByLabelText("Video link")).toHaveValue("https://youtube.com/watch?v=1");
    expect(screen.getByLabelText("Original recipe link")).toHaveValue(
      "https://example.com/biryani",
    );
  });
});

describe("RecipeForm step structure", () => {
  const url = (t: number) => `https://www.youtube.com/watch?v=tpb8D4q7-g4&t=${t}s`;

  it("keeps sections, step names and timestamps through text edits, adds and deletes", async () => {
    const user = userEvent.setup();
    const seen = capturePatch();
    renderForm(
      makeRecipeFixture({
        recipeInstructions: [
          {
            "@type": "HowToSection",
            name: "Marinate",
            itemListElement: [
              { "@type": "HowToStep", name: "Grind", text: "Grind cardamom.", url: url(178) },
              { "@type": "HowToStep", text: "Season chicken.", url: url(66) },
            ],
          },
          {
            "@type": "HowToSection",
            name: "Cook",
            itemListElement: [{ "@type": "HowToStep", text: "Seal the pot.", url: url(700) }],
          },
        ],
      }),
    );

    const steps = () => screen.getAllByPlaceholderText("Step-by-step instructions");
    await user.type(steps()[0], " Finely.");
    await user.click(screen.getByRole("button", { name: "Remove method 2" }));
    await user.click(screen.getByRole("button", { name: /Add method/ }));
    await user.type(steps()[2], "Rest 10 minutes.");
    // A step added but left blank is dropped on save.
    await user.click(screen.getByRole("button", { name: /Add method/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body?.recipeInstructions).toEqual([
      {
        "@type": "HowToSection",
        name: "Marinate",
        itemListElement: [
          { "@type": "HowToStep", name: "Grind", text: "Grind cardamom. Finely.", url: url(178) },
        ],
      },
      {
        "@type": "HowToSection",
        name: "Cook",
        itemListElement: [
          { "@type": "HowToStep", text: "Seal the pot.", url: url(700) },
          { "@type": "HowToStep", text: "Rest 10 minutes." },
        ],
      },
    ]);
  });

  it("keeps step timestamps from pasted JSON-LD", async () => {
    const user = userEvent.setup();
    const seen = captureCreate();
    stubClipboard(
      JSON.stringify({
        "@type": "Recipe",
        name: "Biryani",
        recipeInstructions: [{ "@type": "HowToStep", text: "Grind.", url: url(178) }],
      }),
    );
    renderForm();

    await user.click(screen.getByRole("button", { name: /Paste JSON-LD/ }));
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("Biryani"));
    await user.click(screen.getByRole("button", { name: "Add recipe" }));

    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body?.recipeInstructions).toEqual([
      { "@type": "HowToStep", text: "Grind.", url: url(178) },
    ]);
  });
});
