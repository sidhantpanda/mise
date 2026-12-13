import { useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Recipe } from "common";
import { recipeYouTubeVideo, YOUTUBE_EMBED_ORIGIN, youTubeEmbedUrl } from "@/lib/youtube";
import { cn } from "@/lib/utils";

export type RecipeVideoHandle = {
  /** Scrolls to the player and plays from `seconds`. */
  seekTo: (seconds: number) => void;
};

/**
 * Plays the recipe's video in place when it's on YouTube; renders nothing for
 * any other link (the About section still links to it). Exposes `seekTo` so the
 * method's step timestamps can drive it.
 */
export function RecipeVideo({ recipe, ref }: { recipe: Recipe; ref?: Ref<RecipeVideoHandle> }) {
  const sectionRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  // Set when a timestamp is clicked before the (lazy) player has loaded: the
  // player then starts there instead of being seeked.
  const [startAt, setStartAt] = useState<number | null>(null);
  const video = recipeYouTubeVideo(recipe);

  useImperativeHandle(
    ref,
    () => ({
      seekTo(seconds) {
        sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        const player = frameRef.current?.contentWindow;
        if (loaded && player) {
          // The IFrame Player API's postMessage protocol (enablejsapi=1).
          for (const [func, args] of [
            ["seekTo", [seconds, true]],
            ["playVideo", []],
          ] as const) {
            player.postMessage(
              JSON.stringify({ event: "command", func, args }),
              YOUTUBE_EMBED_ORIGIN,
            );
          }
        } else {
          setStartAt(seconds);
        }
      },
    }),
    [loaded],
  );

  if (!video) return null;

  const name = recipe.video?.name;
  const src =
    startAt === null
      ? youTubeEmbedUrl(video)
      : youTubeEmbedUrl({ ...video, start: startAt }, { autoplay: true });
  return (
    <section
      ref={sectionRef}
      aria-labelledby="recipe-video-heading"
      className="mt-6 scroll-mt-28 rounded-2xl border border-border bg-card p-4 sm:p-6"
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
          ref={frameRef}
          src={src}
          title={name || `Video: ${recipe.name}`}
          className="h-full w-full"
          loading="lazy"
          onLoad={() => setLoaded(true)}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    </section>
  );
}
