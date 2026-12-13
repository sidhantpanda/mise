import { httpUrl, isRecord } from "./schema-json.js";

export type HowToStep = {
  "@type": "HowToStep";
  name?: string;
  text: string;
  /**
   * A link for this step — typically the recipe's video at the moment the step
   * happens (e.g. a YouTube URL with `t=178s`). Always http(s).
   */
  url?: string;
};

export type HowToSection = {
  "@type": "HowToSection";
  name?: string;
  itemListElement: HowToStep[];
};

export type RecipeInstruction = HowToStep | HowToSection;

function optionalName(value: Record<string, unknown>) {
  return typeof value.name === "string" && value.name.trim() ? value.name.trim() : undefined;
}

function normalizeStep(value: unknown): HowToStep[] {
  return normalizeRecipeInstructions(value).flatMap((instruction) =>
    instruction["@type"] === "HowToSection" ? instruction.itemListElement : [instruction],
  );
}

export function normalizeRecipeInstructions(value: unknown): RecipeInstruction[] {
  if (typeof value === "string") {
    const text = value.trim();
    return text ? [{ "@type": "HowToStep", text }] : [];
  }

  if (Array.isArray(value)) return value.flatMap(normalizeRecipeInstructions);
  if (!isRecord(value)) return [];

  const text = typeof value.text === "string" ? value.text.trim() : "";
  if (text) {
    const url = httpUrl(value.url);
    return [
      {
        "@type": "HowToStep",
        ...(optionalName(value) ? { name: optionalName(value) } : {}),
        text,
        ...(url ? { url } : {}),
      },
    ];
  }

  const steps = normalizeStep(value.itemListElement);
  if (steps.length === 0) return [];

  if (value["@type"] === "HowToSection" || optionalName(value)) {
    return [
      {
        "@type": "HowToSection",
        ...(optionalName(value) ? { name: optionalName(value) } : {}),
        itemListElement: steps,
      },
    ];
  }

  return steps;
}

/**
 * Rewrites steps by their position in reading order (counting across sections),
 * keeping everything else — sections, names, step links. Returning null drops a
 * step; a section left with no steps is dropped too.
 */
export function mapInstructionSteps(
  instructions: RecipeInstruction[],
  fn: (step: HowToStep, index: number) => HowToStep | null,
): RecipeInstruction[] {
  let index = 0;
  const next = (step: HowToStep) => fn(step, index++);
  return instructions.flatMap((instruction): RecipeInstruction[] => {
    if (instruction["@type"] === "HowToSection") {
      const steps = instruction.itemListElement.flatMap((step) => next(step) ?? []);
      return steps.length ? [{ ...instruction, itemListElement: steps }] : [];
    }
    const step = next(instruction);
    return step ? [step] : [];
  });
}

/** Appends a step after the last one — inside the last section, if it ends with one. */
export function appendInstructionStep(
  instructions: RecipeInstruction[],
  step: HowToStep,
): RecipeInstruction[] {
  const last = instructions[instructions.length - 1];
  if (last?.["@type"] === "HowToSection") {
    return [
      ...instructions.slice(0, -1),
      { ...last, itemListElement: [...last.itemListElement, step] },
    ];
  }
  return [...instructions, step];
}
