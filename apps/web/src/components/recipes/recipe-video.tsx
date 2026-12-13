import { httpUrl, type Recipe } from "common";
import { parseYouTubeUrl, youTubeEmbedUrl } from "@/lib/youtube";
import { cn } from "@/lib/utils";

/**
 * Plays the recipe's video in place when it's on YouTube; renders nothing for
 * any other link (the About section still links to it).
 */
export function RecipeVideo({ recipe }: { recipe: Recipe }) {
  const video =
    parseYouTubeUrl(httpUrl(recipe.video?.url)) ?? parseYouTubeUrl(httpUrl(recipe.video?.embedUrl));
  if (!video) return null;

  const name = recipe.video?.name;
  return (
    <section
      aria-labelledby="recipe-video-heading"
      className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-6"
    >
      <h2 id="recipe-video-heading" className="text-display text-xl">
        Video
      </h2>
      {name && <p className="mt-1 text-sm text-muted-foreground">{name}</p>}
      <div
        className={cn(
          "mt-4 overflow-hidden rounded-xl bg-black",
          video.short ? "mx-auto aspect-9/16 max-w-xs" : "aspect-video",
        )}
      >
        <iframe
          src={youTubeEmbedUrl(video)}
          title={name || `Video: ${recipe.name}`}
          className="h-full w-full"
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    </section>
  );
}
