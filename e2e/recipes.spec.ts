import { expect, test } from "@playwright/test";
import { signUpAndOnboard } from "./helpers";

test("create a recipe through the form, see it on the list, view, edit, and delete it", async ({
  page,
}) => {
  await signUpAndOnboard(page);

  await page.goto("/recipes/new");
  await page.getByPlaceholder("e.g. Lemon roasted chicken").fill("E2E Tomato Soup");
  await page.getByPlaceholder("e.g. 2 cloves garlic, minced").fill("Tomatoes");
  await page.getByPlaceholder("Step-by-step instructions").fill("Simmer the tomatoes.");
  await page.getByRole("button", { name: "Add recipe" }).click();

  // The form navigates to the new recipe's detail page on success.
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/);
  await expect(page.getByRole("heading", { name: "E2E Tomato Soup", level: 1 })).toBeVisible();

  await page.goto("/recipes");
  await expect(page.getByText("E2E Tomato Soup")).toBeVisible();
  await page.getByText("E2E Tomato Soup").click();
  await expect(page).toHaveURL(/\/recipes\/[^/]+$/);

  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/recipes\/edit\/[^/]+$/);
  await page.getByPlaceholder("e.g. Lemon roasted chicken").fill("E2E Tomato Soup (Updated)");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("heading", { name: "E2E Tomato Soup (Updated)", level: 1 }),
  ).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete recipe" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  await expect(page.getByText("E2E Tomato Soup (Updated)")).toHaveCount(0);
});

test("upload a cover photo and see it served in responsive sizes", async ({ page }) => {
  await signUpAndOnboard(page);

  await page.goto("/recipes/new");
  await page.getByPlaceholder("e.g. Lemon roasted chicken").fill("E2E Photo Pie");
  // Any real raster image will do; the bundled placeholder art is a PNG.
  await page.getByLabel("Cover photo").setInputFiles("apps/web/public/assets/placeholder-1.png");
  await expect(page.getByRole("img", { name: "Cover photo preview" })).toHaveAttribute(
    "src",
    /\/api\/assets\/[0-9a-f-]+\/tablet$/,
  );
  await page.getByRole("button", { name: "Add recipe" }).click();

  await expect(page.getByRole("heading", { name: "E2E Photo Pie", level: 1 })).toBeVisible();
  const hero = page.getByRole("img", { name: "E2E Photo Pie" }).first();
  await expect(hero).toHaveAttribute("srcset", /\/api\/assets\/[0-9a-f-]+\/thumb 320w/);
  // The variant actually loaded from object storage (a broken image has no width).
  await expect
    .poll(() => hero.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);

  // Switching to a URL and saving detaches (and deletes) the uploaded photo.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: /Use an image URL instead/ }).click();
  await expect(page.getByLabel("Cover image URL")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "E2E Photo Pie", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: "E2E Photo Pie" }).first()).toHaveAttribute(
    "src",
    /\/assets\/placeholder-\d\.png$/,
  );
});
