import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, ChefHat, PlayCircle, UserRound } from "lucide-react";
import { formatDuration, httpUrl, type Recipe } from "common";
import { linkHost } from "@/lib/links";

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
    >
      {children}
      <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
    </a>
  );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-foreground">
        {icon}
      </div>
      <div className="min-w-0">
        <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 break-words text-sm">{children}</dd>
      </div>
    </div>
  );
}

/**
 * Where a recipe comes from: its chef, a video of it being made, the original
 * recipe, and who in the household saved it. Renders nothing when there's none of
 * those. Links are re-checked as http(s) before they reach an href.
 */
export function RecipeAbout({ recipe, currentUserId }: { recipe: Recipe; currentUserId?: string }) {
  const chef = recipe.author?.name;
  const chefUrl = httpUrl(recipe.author?.url);
  const videoUrl = httpUrl(recipe.video?.url);
  const sourceUrl = httpUrl(recipe.isBasedOn);
  const addedBy = recipe.addedBy;
  // An imported video often doubles as the source; don't list the same link twice.
  const showSource = sourceUrl && sourceUrl !== videoUrl;

  if (!chef && !videoUrl && !showSource && !addedBy) return null;

  const videoLength = recipe.video?.duration ? formatDuration(recipe.video.duration) : null;

  return (
    <section
      aria-labelledby="recipe-about-heading"
      className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-6"
    >
      <h2 id="recipe-about-heading" className="text-display text-xl">
        About
      </h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        {chef && (
          <Row icon={<ChefHat className="size-4" />} label="Chef">
            {chefUrl ? <ExternalLink href={chefUrl}>{chef}</ExternalLink> : chef}
          </Row>
        )}
        {videoUrl && (
          <Row icon={<PlayCircle className="size-4" />} label="Video">
            <ExternalLink href={videoUrl}>Watch on {linkHost(videoUrl)}</ExternalLink>
            {videoLength && videoLength !== "0 min" && (
              <span className="text-muted-foreground"> · {videoLength}</span>
            )}
          </Row>
        )}
        {showSource && (
          <Row icon={<BookOpen className="size-4" />} label="Original recipe">
            <ExternalLink href={sourceUrl}>{linkHost(sourceUrl)}</ExternalLink>
          </Row>
        )}
        {addedBy && (
          <Row icon={<UserRound className="size-4" />} label="Added by">
            {addedBy.identifier === currentUserId ? "You" : addedBy.name}
          </Row>
        )}
      </dl>
    </section>
  );
}
