import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/field";
import { WriteGuard } from "@/components/write-guard";
import { ImagePlus, Link2, Plus, Trash2, Sparkles } from "lucide-react";
import {
  httpUrl,
  schemaAuthorOf,
  schemaUrlOf,
  type ImageAsset,
  type Recipe,
  type RecipeInstruction,
} from "common";
import { ImageUpload } from "@/components/image-upload";
import { useCreateRecipe, useUpdateRecipe } from "@/hooks/mutations";
import { toast } from "sonner";

const blank = () => ({
  name: "",
  description: "",
  // The cover is either an uploaded photo or a linked URL; both are kept while
  // editing so toggling doesn't lose either, and `imageSource` decides on save.
  image: "",
  imageAsset: null as ImageAsset | null,
  imageSource: "upload" as "upload" | "url",
  prepTime: "15",
  cookTime: "30",
  yield: "4 servings",
  category: "Main Course",
  cuisine: "",
  keywords: "",
  // About: where the recipe comes from. All optional, all public http(s) links.
  chef: "",
  chefUrl: "",
  videoUrl: "",
  sourceUrl: "",
  ingredients: [""],
  instructions: [""],
  structuredInstructions: null as RecipeInstruction[] | null,
  schemaJson: null as Record<string, unknown> | null,
});

type RecipeFormState = ReturnType<typeof blank>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);

const asStringArray = (value: unknown) => {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" ? [value] : [];
};

const isRecipeNode = (value: unknown) => {
  if (!isRecord(value)) return false;
  const type = value["@type"];
  return type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"));
};

const optionalName = (value: Record<string, unknown>) =>
  typeof value.name === "string" && value.name.trim() ? value.name.trim() : undefined;

const isHowToSection = (
  instruction: RecipeInstruction,
): instruction is Extract<RecipeInstruction, { "@type": "HowToSection" }> =>
  instruction["@type"] === "HowToSection";

const normalizeInstructionSteps = (
  value: unknown,
): Extract<RecipeInstruction, { "@type": "HowToStep" }>[] =>
  normalizeInstructions(value).flatMap((instruction) =>
    isHowToSection(instruction) ? instruction.itemListElement : [instruction],
  );

const normalizeInstructions = (value: unknown): RecipeInstruction[] => {
  if (typeof value === "string") {
    const text = value.trim();
    return text ? [{ "@type": "HowToStep", text }] : [];
  }

  if (Array.isArray(value)) return value.flatMap(normalizeInstructions);
  if (!isRecord(value)) return [];

  const directText = asString(value.text).trim();
  if (directText) {
    const name = optionalName(value);
    return [{ "@type": "HowToStep", ...(name ? { name } : {}), text: directText }];
  }

  const steps = normalizeInstructionSteps(value.itemListElement);
  if (steps.length === 0) return [];

  const name = optionalName(value);
  if (value["@type"] === "HowToSection" || name) {
    return [{ "@type": "HowToSection", ...(name ? { name } : {}), itemListElement: steps }];
  }

  return steps;
};

const instructionTexts = (instructions: RecipeInstruction[]) => {
  return instructions.flatMap((instruction) =>
    isHowToSection(instruction)
      ? instruction.itemListElement.map((step) => step.text)
      : [instruction.text],
  );
};

const minutesToISO = (m: string) => {
  const n = parseInt(m || "0", 10) || 0;
  if (n <= 0) return "PT0M";
  const h = Math.floor(n / 60);
  const r = n % 60;
  return `PT${h ? `${h}H` : ""}${r ? `${r}M` : h ? "" : "0M"}`;
};

const isoToMinutes = (iso: string) => {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
  return (parseInt(m?.[1] || "0") * 60 + parseInt(m?.[2] || "0")).toString();
};

const formFromRecipe = (recipe: Recipe | undefined): RecipeFormState =>
  recipe
    ? {
        name: recipe.name,
        description: recipe.description,
        image: recipe.imageAsset ? "" : recipe.image[0] || "",
        imageAsset: recipe.imageAsset ?? null,
        imageSource: !recipe.imageAsset && recipe.image[0] ? "url" : "upload",
        prepTime: isoToMinutes(recipe.prepTime),
        cookTime: isoToMinutes(recipe.cookTime),
        yield: recipe.recipeYield,
        category: recipe.recipeCategory,
        cuisine: recipe.recipeCuisine,
        keywords: recipe.keywords.join(", "),
        chef: recipe.author?.name ?? "",
        chefUrl: recipe.author?.url ?? "",
        videoUrl: recipe.video?.url ?? "",
        sourceUrl: recipe.isBasedOn ?? "",
        ingredients: recipe.recipeIngredient.length ? recipe.recipeIngredient : [""],
        instructions: recipe.recipeInstructions.length
          ? instructionTexts(recipe.recipeInstructions)
          : [""],
        structuredInstructions: recipe.recipeInstructions.length ? recipe.recipeInstructions : null,
        schemaJson: recipe,
      }
    : blank();

export function RecipeForm({
  recipe,
  onSaved,
  onCancel,
}: {
  recipe?: Recipe;
  onSaved?: (r: Recipe) => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState(() => formFromRecipe(recipe));
  const createRecipe = useCreateRecipe();
  const updateRecipe = useUpdateRecipe();
  const saving = createRecipe.isPending || updateRecipe.isPending;

  // Re-seed the form when a different recipe is passed in. Done while rendering
  // rather than in an effect, per
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  const [syncedRecipe, setSyncedRecipe] = useState(recipe);
  if (recipe !== syncedRecipe) {
    setSyncedRecipe(recipe);
    setForm(formFromRecipe(recipe));
  }

  const update = <K extends keyof RecipeFormState>(k: K, v: RecipeFormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const setIng = (i: number, v: string) =>
    setForm((f) => ({ ...f, ingredients: f.ingredients.map((x, j) => (i === j ? v : x)) }));
  const addIng = () => setForm((f) => ({ ...f, ingredients: [...f.ingredients, ""] }));
  const delIng = (i: number) =>
    setForm((f) => ({ ...f, ingredients: f.ingredients.filter((_, j) => j !== i) || [""] }));

  const setStep = (i: number, v: string) =>
    setForm((f) => ({
      ...f,
      structuredInstructions: null,
      instructions: f.instructions.map((x, j) => (i === j ? v : x)),
    }));
  const addStep = () =>
    setForm((f) => ({
      ...f,
      structuredInstructions: null,
      instructions: [...f.instructions, ""],
    }));
  const delStep = (i: number) =>
    setForm((f) => {
      const instructions = f.instructions.filter((_, j) => j !== i);
      return {
        ...f,
        structuredInstructions: null,
        instructions: instructions.length ? instructions : [""],
      };
    });

  const tryImportJsonLd = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      const parsed: unknown = JSON.parse(txt);
      const data = Array.isArray(parsed) ? parsed[0] : parsed;
      if (!isRecord(data)) throw new Error("Invalid JSON-LD");

      const graph = data["@graph"];
      const graphRecipe = Array.isArray(graph) ? graph.find(isRecipeNode) : undefined;
      const r = isRecord(graphRecipe) ? graphRecipe : data;
      const image = Array.isArray(r.image) ? r.image[0] : r.image;
      const ingredients = asStringArray(r.recipeIngredient);
      const structuredInstructions = normalizeInstructions(r.recipeInstructions);
      const steps = instructionTexts(structuredInstructions);

      const importedImage = asString(image);
      const chef = schemaAuthorOf(r.author);
      setForm((f) => ({
        name: asString(r.name),
        description: asString(r.description),
        // A linked image in the JSON-LD takes over; otherwise keep any photo
        // already uploaded in this form.
        image: importedImage,
        imageAsset: f.imageAsset,
        imageSource: importedImage ? "url" : f.imageSource,
        prepTime: isoToMinutes(asString(r.prepTime, "PT0M")),
        cookTime: isoToMinutes(asString(r.cookTime, "PT0M")),
        yield: asString(r.recipeYield, "4 servings"),
        category: asString(r.recipeCategory, "Main Course"),
        cuisine: asString(r.recipeCuisine),
        keywords: Array.isArray(r.keywords)
          ? asStringArray(r.keywords).join(", ")
          : asString(r.keywords),
        chef: chef?.name ?? "",
        chefUrl: chef?.url ?? "",
        videoUrl: schemaUrlOf(r.video) ?? "",
        sourceUrl: schemaUrlOf(r.isBasedOn) ?? schemaUrlOf(r.url) ?? "",
        ingredients: ingredients.length ? ingredients : [""],
        instructions: steps.length ? steps : [""],
        structuredInstructions: structuredInstructions.length ? structuredInstructions : null,
        schemaJson: r,
      }));
      toast.success("Imported Schema.org Recipe from clipboard");
    } catch {
      toast.error("Couldn't read JSON-LD from clipboard");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Recipe needs a name");
      return;
    }
    const links = [
      ["Chef link", form.chefUrl],
      ["Video link", form.videoUrl],
      ["Original recipe link", form.sourceUrl],
    ] as const;
    const badLink = links.find(([, value]) => value.trim() && !httpUrl(value));
    if (badLink) {
      toast.error(`${badLink[0]} must be a web address starting with http:// or https://`);
      return;
    }
    const chef = form.chef.trim();
    const ingredients = form.ingredients.map((s) => s.trim()).filter(Boolean);
    const instructions = form.instructions.map((s) => s.trim()).filter(Boolean);
    const prep = minutesToISO(form.prepTime);
    const cook = minutesToISO(form.cookTime);
    const total = `PT${parseInt(form.prepTime || "0") + parseInt(form.cookTime || "0") || 0}M`;
    // Leave empty rather than writing a stock placeholder into the record —
    // display surfaces (listing, detail page) fill in a deterministic
    // placeholder from the name when there's no real image.
    const useUpload = form.imageSource === "upload";
    const imageAssetId = useUpload ? (form.imageAsset?.identifier ?? null) : null;
    const image = !useUpload && form.image.trim() ? [form.image.trim()] : [];
    const keywords = form.keywords
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    const recipeInstructions =
      form.structuredInstructions ??
      instructions.map((text) => ({ "@type": "HowToStep" as const, text }));

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      image,
      imageAssetId,
      // The chef. Who saved the recipe (addedBy) is derived on the server.
      author: { name: chef, url: chef ? form.chefUrl.trim() : "" },
      video: form.videoUrl.trim() || null,
      isBasedOn: form.sourceUrl.trim() || null,
      prepTime: prep,
      cookTime: cook,
      totalTime: total,
      recipeYield: form.yield,
      recipeCategory: form.category,
      recipeCuisine: form.cuisine || "Modern",
      keywords,
      recipeIngredient: ingredients,
      recipeInstructions,
      schemaJson: {
        ...(form.schemaJson ?? {}),
        "@context": "https://schema.org",
        "@type": "Recipe",
        name: form.name.trim(),
        description: form.description.trim(),
        image,
        prepTime: prep,
        cookTime: cook,
        totalTime: total,
        recipeYield: form.yield,
        recipeCategory: form.category,
        recipeCuisine: form.cuisine || "Modern",
        keywords,
        recipeIngredient: ingredients,
        recipeInstructions,
      },
    };

    try {
      if (recipe) {
        const updated = await updateRecipe.mutateAsync({ id: recipe.identifier, patch: payload });
        toast.success("Recipe updated");
        onSaved?.(updated);
      } else {
        const created = await createRecipe.mutateAsync(payload);
        toast.success("Recipe added to your library");
        onSaved?.(created);
      }
    } catch {
      toast.error("Couldn't save recipe. Please try again.");
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-5 bg-card border border-border rounded-2xl p-4 sm:p-6">
        <div>
          <h2 className="text-display text-2xl">Recipe details</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Stored as a Schema.org Recipe — portable to any compliant tool.
          </p>
        </div>

        <Button
          type="button"
          variant="ghost"
          onClick={tryImportJsonLd}
          className="h-auto min-h-10 w-full gap-2 rounded-lg border border-dashed border-border bg-secondary/40 px-3 py-2 font-normal hover:bg-secondary"
        >
          <Sparkles className="size-4 shrink-0 text-accent" />
          <span>Paste JSON-LD from clipboard to autofill</span>
        </Button>

        <Field label="Name">
          <Input
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            placeholder="e.g. Lemon roasted chicken"
            autoFocus
          />
        </Field>

        <Field label="Description">
          <Textarea
            rows={3}
            value={form.description}
            onChange={(e) => update("description", e.target.value)}
            placeholder="A short, mouth-watering blurb"
          />
        </Field>

        <div className="space-y-1.5">
          {form.imageSource === "upload" ? (
            <>
              <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Cover photo
              </Label>
              <ImageUpload
                label="Cover photo"
                value={form.imageAsset}
                onChange={(asset) => update("imageAsset", asset)}
                sizes="(min-width: 1024px) 40vw, 100vw"
                className="max-w-xl"
              />
            </>
          ) : (
            <Field label="Cover image URL">
              <Input
                value={form.image}
                onChange={(e) => update("image", e.target.value)}
                placeholder="https://…"
                inputMode="url"
              />
            </Field>
          )}
          <Button
            type="button"
            variant="link"
            onClick={() => update("imageSource", form.imageSource === "upload" ? "url" : "upload")}
            className="h-auto gap-1.5 p-0 text-xs font-normal text-muted-foreground"
          >
            {form.imageSource === "upload" ? (
              <>
                <Link2 className="size-3.5" /> Use an image URL instead
              </>
            ) : (
              <>
                <ImagePlus className="size-3.5" /> Upload a photo instead
              </>
            )}
          </Button>
        </div>

        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Prep (min)">
            <Input
              type="number"
              min={0}
              value={form.prepTime}
              onChange={(e) => update("prepTime", e.target.value)}
            />
          </Field>
          <Field label="Cook (min)">
            <Input
              type="number"
              min={0}
              value={form.cookTime}
              onChange={(e) => update("cookTime", e.target.value)}
            />
          </Field>
          <Field label="Yield">
            <Input value={form.yield} onChange={(e) => update("yield", e.target.value)} />
          </Field>
          <Field label="Category">
            <Input value={form.category} onChange={(e) => update("category", e.target.value)} />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Cuisine">
            <Input
              value={form.cuisine}
              onChange={(e) => update("cuisine", e.target.value)}
              placeholder="Italian, Japanese…"
            />
          </Field>
          <Field label="Tags (comma-separated)">
            <Input
              value={form.keywords}
              onChange={(e) => update("keywords", e.target.value)}
              placeholder="weeknight, vegan"
            />
          </Field>
        </div>

        <div
          role="group"
          aria-labelledby="recipe-form-about"
          className="space-y-3 border-t border-border pt-5"
        >
          <div>
            <h3 id="recipe-form-about" className="text-display text-lg">
              About
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Where the recipe comes from. Shown on the recipe page; all optional.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Chef">
              <Input
                value={form.chef}
                onChange={(e) => update("chef", e.target.value)}
                placeholder="Who created it"
                autoComplete="off"
              />
            </Field>
            <Field label="Chef link">
              <Input
                type="url"
                inputMode="url"
                value={form.chefUrl}
                onChange={(e) => update("chefUrl", e.target.value)}
                placeholder="https://youtube.com/@…"
                disabled={!form.chef.trim()}
              />
            </Field>
            <Field label="Video link">
              <Input
                type="url"
                inputMode="url"
                value={form.videoUrl}
                onChange={(e) => update("videoUrl", e.target.value)}
                placeholder="https://youtube.com/watch?v=…"
              />
            </Field>
            <Field label="Original recipe link">
              <Input
                type="url"
                inputMode="url"
                value={form.sourceUrl}
                onChange={(e) => update("sourceUrl", e.target.value)}
                placeholder="https://…"
              />
            </Field>
          </div>
        </div>
      </div>

      <aside className="order-last lg:order-none lg:row-span-2 space-y-4">
        <div className="bg-card border border-border rounded-2xl p-4 sm:p-6 lg:sticky lg:top-28">
          <h2 className="text-display text-xl mb-3">Save recipe</h2>
          <p className="text-sm text-muted-foreground">
            Add ingredients and method steps, then save to your library.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <WriteGuard className="w-full" side="top">
              <Button
                type="submit"
                disabled={saving}
                className="h-10 w-full rounded-full px-6 shadow-none hover:bg-primary hover:opacity-90 disabled:opacity-60"
              >
                {saving ? "Saving…" : recipe ? "Save changes" : "Add recipe"}
              </Button>
            </WriteGuard>
            {onCancel && (
              <Button
                type="button"
                variant="ghost"
                onClick={onCancel}
                className="h-10 rounded-full border border-border bg-card px-5 font-normal hover:bg-accent hover:text-accent-foreground"
              >
                Cancel
              </Button>
            )}
          </div>
        </div>
      </aside>

      <div className="min-w-0 space-y-5 bg-card border border-border rounded-2xl p-4 sm:p-6">
        <RepeatList
          label="Ingredients"
          items={form.ingredients}
          placeholder="e.g. 2 cloves garlic, minced"
          onChange={setIng}
          onAdd={addIng}
          onRemove={delIng}
        />

        <RepeatList
          label="Method"
          items={form.instructions}
          placeholder="Step-by-step instructions"
          multiline
          onChange={setStep}
          onAdd={addStep}
          onRemove={delStep}
        />
      </div>
    </form>
  );
}

function RepeatList({
  label,
  items,
  placeholder,
  multiline,
  onChange,
  onAdd,
  onRemove,
}: {
  label: string;
  items: string[];
  placeholder?: string;
  multiline?: boolean;
  onChange: (i: number, v: string) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</Label>
      <div className="space-y-2">
        {items.map((v, i) => (
          <div key={i} className="flex gap-2 items-start">
            <div className="shrink-0 mt-2 text-xs text-muted-foreground w-5 text-right">
              {i + 1}.
            </div>
            {multiline ? (
              <Textarea
                rows={2}
                value={v}
                onChange={(e) => onChange(i, e.target.value)}
                placeholder={placeholder}
                className="min-w-0 flex-1"
              />
            ) : (
              <Input
                value={v}
                onChange={(e) => onChange(i, e.target.value)}
                placeholder={placeholder}
                className="min-w-0 flex-1"
              />
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onRemove(i)}
              aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
              className="mt-1 size-9 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="link"
        onClick={onAdd}
        className="h-auto justify-start gap-1.5 p-0 font-normal"
      >
        <Plus className="size-4" /> Add{" "}
        {label.toLowerCase().endsWith("s") ? label.toLowerCase().slice(0, -1) : label.toLowerCase()}
      </Button>
    </div>
  );
}
