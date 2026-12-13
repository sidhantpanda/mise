import { Play } from "lucide-react";
import type { HowToStep, RecipeInstruction } from "common";
import { Button } from "@/components/ui/button";
import { formatTimestamp, stepVideoStart } from "@/lib/youtube";

/**
 * The embedded YouTube video steps can jump into. A step shows a timestamp only
 * when its link is this same video with a start time.
 */
export type MethodVideo = { videoId: string; onSeek: (seconds: number) => void };

// Renders a recipe's method as numbered steps, flattening HowToSection groups
// while keeping their section headings. Shared by the household recipe page and
// the public library preview so both render instructions identically.
export function RecipeMethod({
  instructions,
  video,
}: {
  instructions: RecipeInstruction[];
  video?: MethodVideo;
}) {
  return (
    <div className="space-y-7">
      {numberSteps(instructions).map((block, index) => {
        if (block.kind === "section") {
          if (block.steps.length === 0) return null;

          return (
            <section key={`${block.name ?? "section"}-${index}`} className="space-y-4">
              {block.name && <h3 className="text-display text-xl">{block.name}</h3>}
              <div className="space-y-5">
                {block.steps.map(({ number, step }, stepIndex) => (
                  <MethodStep
                    key={`${block.name ?? "section"}-${stepIndex}`}
                    number={number}
                    step={step}
                    video={video}
                  />
                ))}
              </div>
            </section>
          );
        }

        return <MethodStep key={index} number={block.number} step={block.step} video={video} />;
      })}
    </div>
  );
}

type NumberedStep = { number: number; step: HowToStep };
type MethodBlock =
  ({ kind: "step" } & NumberedStep) | { kind: "section"; name?: string; steps: NumberedStep[] };

// Assigns continuous step numbers across sections up front, so rendering stays
// pure (no counter mutated from inside render callbacks).
function numberSteps(instructions: RecipeInstruction[]): MethodBlock[] {
  const blocks: MethodBlock[] = [];
  let number = 0;
  for (const instruction of instructions) {
    if (isHowToSection(instruction)) {
      const steps: NumberedStep[] = [];
      for (const step of instruction.itemListElement) {
        number += 1;
        steps.push({ number, step });
      }
      blocks.push({ kind: "section", name: instruction.name, steps });
    } else {
      number += 1;
      blocks.push({ kind: "step", number, step: instruction });
    }
  }
  return blocks;
}

function MethodStep({
  number,
  step,
  video,
}: {
  number: number;
  step: HowToStep;
  video?: MethodVideo;
}) {
  const start = video ? stepVideoStart(step.url, video.videoId) : undefined;
  return (
    <div className="flex gap-3 sm:gap-4">
      <div className="shrink-0 size-8 sm:size-9 rounded-full bg-primary text-primary-foreground grid place-items-center text-display text-lg">
        {number}
      </div>
      <p className="text-[15px] leading-relaxed pt-1.5">
        {step.text}
        {video && start !== undefined && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => video.onSeek(start)}
            aria-label={`Play the video from ${formatTimestamp(start)}`}
            className="ml-2 h-6 gap-1 rounded-full bg-secondary px-2 align-middle text-xs font-medium tabular-nums text-secondary-foreground hover:bg-primary hover:text-primary-foreground [&_svg]:size-3"
          >
            <Play className="fill-current" />
            {formatTimestamp(start)}
          </Button>
        )}
      </p>
    </div>
  );
}

function isHowToSection(
  instruction: RecipeInstruction,
): instruction is Extract<RecipeInstruction, { "@type": "HowToSection" }> {
  return instruction["@type"] === "HowToSection";
}
