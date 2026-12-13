import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeRecipeFixture } from "../../../test/fixtures/recipe";
import { RecipeAbout } from "./recipe-about";

const about = () => screen.getByRole("region", { name: "About" });

describe("RecipeAbout", () => {
  it("shows the chef, video, original recipe and who added it", () => {
    render(
      <RecipeAbout
        recipe={makeRecipeFixture({
          author: { "@type": "Person", name: "Test Chef", url: "https://www.youtube.com/@chef" },
          video: {
            "@type": "VideoObject",
            url: "https://www.youtube.com/watch?v=1",
            duration: "PT14M34S",
          },
          isBasedOn: "https://www.example.com/biryani",
          addedBy: { identifier: "u2", name: "Sam" },
        })}
        currentUserId="u1"
      />,
    );

    const chef = within(about()).getByRole("link", { name: /Test Chef/ });
    expect(chef).toHaveAttribute("href", "https://www.youtube.com/@chef");
    expect(chef).toHaveAttribute("target", "_blank");
    expect(chef).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(about()).getByRole("link", { name: /Watch on youtube.com/ })).toHaveAttribute(
      "href",
      "https://www.youtube.com/watch?v=1",
    );
    expect(within(about()).getByText(/14 min/)).toBeInTheDocument();
    expect(within(about()).getByRole("link", { name: /example.com/ })).toHaveAttribute(
      "href",
      "https://www.example.com/biryani",
    );
    expect(within(about()).getByText("Sam")).toBeInTheDocument();
  });

  it("says You for the current user and shows an unlinked chef as text", () => {
    render(
      <RecipeAbout
        recipe={makeRecipeFixture({ author: { "@type": "Person", name: "Nonna" } })}
        currentUserId="u1"
      />,
    );
    expect(within(about()).getByText("Nonna")).toBeInTheDocument();
    expect(within(about()).queryByRole("link")).not.toBeInTheDocument();
    expect(within(about()).getByText("You")).toBeInTheDocument();
  });

  it("doesn't list the source again when it's the video", () => {
    const url = "https://www.youtube.com/watch?v=1";
    render(
      <RecipeAbout
        recipe={makeRecipeFixture({ video: { "@type": "VideoObject", url }, isBasedOn: url })}
      />,
    );
    expect(within(about()).getAllByRole("link")).toHaveLength(1);
    expect(within(about()).queryByText("Original recipe")).not.toBeInTheDocument();
  });

  it("never renders a non-http(s) link", () => {
    render(
      <RecipeAbout
        recipe={makeRecipeFixture({
          author: { "@type": "Person", name: "X", url: "javascript:alert(1)" },
          video: { "@type": "VideoObject", url: "javascript:alert(1)" },
          isBasedOn: "data:text/html,x",
          addedBy: undefined,
        })}
      />,
    );
    expect(within(about()).queryByRole("link")).not.toBeInTheDocument();
    expect(within(about()).getByText("X")).toBeInTheDocument();
  });

  it("renders nothing when there's nothing to say", () => {
    const { container } = render(
      <RecipeAbout recipe={makeRecipeFixture({ addedBy: undefined })} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
