import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeRecipeFixture } from "../../../test/fixtures/recipe";
import { RecipeVideo } from "./recipe-video";

const youtube = (url: string, extra = {}) =>
  makeRecipeFixture({ video: { "@type": "VideoObject", url, ...extra } });

describe("RecipeVideo", () => {
  it("embeds a YouTube video with its title", () => {
    render(
      <RecipeVideo
        recipe={youtube("https://www.youtube.com/watch?v=tpb8D4q7-g4&t=30", {
          name: "Dum biryani, start to finish",
        })}
      />,
    );
    expect(screen.getByRole("region", { name: "Video" })).toBeInTheDocument();
    const frame = screen.getByTitle("Dum biryani, start to finish");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/tpb8D4q7-g4?rel=0&start=30",
    );
    expect(frame).toHaveAttribute("loading", "lazy");
    expect(frame).toHaveAttribute("allowfullscreen");
    expect(frame.parentElement?.className).toContain("aspect-video");
  });

  it("uses a portrait frame for Shorts and falls back to the recipe name", () => {
    render(<RecipeVideo recipe={youtube("https://www.youtube.com/shorts/tpb8D4q7-g4")} />);
    const frame = screen.getByTitle("Video: Test Recipe");
    expect(frame.parentElement?.className).toContain("aspect-9/16");
  });

  it("falls back to the VideoObject's embedUrl", () => {
    render(
      <RecipeVideo
        recipe={youtube("https://example.com/watch-page", {
          embedUrl: "https://www.youtube.com/embed/tpb8D4q7-g4",
        })}
      />,
    );
    expect(screen.getByTitle("Video: Test Recipe")).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/tpb8D4q7-g4?rel=0",
    );
  });

  it.each([
    ["no video", makeRecipeFixture()],
    ["a non-YouTube video", youtube("https://vimeo.com/123456")],
  ])("renders nothing for %s", (_label, recipe) => {
    const { container } = render(<RecipeVideo recipe={recipe} />);
    expect(container).toBeEmptyDOMElement();
  });
});
