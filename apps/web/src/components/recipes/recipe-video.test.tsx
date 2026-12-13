import { act, createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeRecipeFixture } from "../../../test/fixtures/recipe";
import { RecipeVideo, type RecipeVideoHandle } from "./recipe-video";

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
      "https://www.youtube-nocookie.com/embed/tpb8D4q7-g4?rel=0&enablejsapi=1&start=30",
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
      "https://www.youtube-nocookie.com/embed/tpb8D4q7-g4?rel=0&enablejsapi=1",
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

describe("RecipeVideo seekTo", () => {
  const recipe = youtube("https://www.youtube.com/watch?v=tpb8D4q7-g4");

  function setup() {
    const ref = createRef<RecipeVideoHandle>();
    render(<RecipeVideo ref={ref} recipe={recipe} />);
    const frame = screen.getByTitle("Video: Test Recipe") as HTMLIFrameElement;
    const scrollIntoView = vi.fn();
    frame.closest("section")!.scrollIntoView = scrollIntoView;
    return { ref, frame, scrollIntoView };
  }

  it("seeks the loaded player with the IFrame API and scrolls to it", () => {
    const { ref, frame, scrollIntoView } = setup();
    fireEvent.load(frame);
    const postMessage = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});

    act(() => ref.current!.seekTo(178));

    expect(scrollIntoView).toHaveBeenCalled();
    expect(
      postMessage.mock.calls.map(([message, origin]) => [JSON.parse(message), origin]),
    ).toEqual([
      [{ event: "command", func: "seekTo", args: [178, true] }, "https://www.youtube-nocookie.com"],
      [{ event: "command", func: "playVideo", args: [] }, "https://www.youtube-nocookie.com"],
    ]);
    expect(frame.src).not.toContain("start=");
  });

  it("starts an unloaded player at the timestamp instead", () => {
    const { ref, frame } = setup();

    act(() => ref.current!.seekTo(66));

    expect(frame.src).toBe(
      "https://www.youtube-nocookie.com/embed/tpb8D4q7-g4?rel=0&enablejsapi=1&start=66&autoplay=1",
    );
  });
});
