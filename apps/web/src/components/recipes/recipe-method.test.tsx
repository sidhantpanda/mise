import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { RecipeInstruction } from "common";
import { RecipeMethod } from "./recipe-method";

describe("RecipeMethod", () => {
  it("renders a flat list of HowToSteps as numbered steps", () => {
    const instructions: RecipeInstruction[] = [
      { "@type": "HowToStep", text: "Chop onions." },
      { "@type": "HowToStep", text: "Boil water." },
    ];
    render(<RecipeMethod instructions={instructions} />);
    expect(screen.getByText("Chop onions.")).toBeInTheDocument();
    expect(screen.getByText("Boil water.")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("renders a HowToSection with its heading and numbers steps across sections", () => {
    const instructions: RecipeInstruction[] = [
      {
        "@type": "HowToSection",
        name: "Prep",
        itemListElement: [{ "@type": "HowToStep", text: "Chop onions." }],
      },
      {
        "@type": "HowToSection",
        name: "Cook",
        itemListElement: [{ "@type": "HowToStep", text: "Boil water." }],
      },
    ];
    render(<RecipeMethod instructions={instructions} />);
    expect(screen.getByRole("heading", { name: "Prep" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cook" })).toBeInTheDocument();
    // Numbering continues across sections rather than restarting at each one.
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("skips an empty section entirely", () => {
    const instructions: RecipeInstruction[] = [
      { "@type": "HowToSection", name: "Empty", itemListElement: [] },
      { "@type": "HowToStep", text: "Only step." },
    ];
    render(<RecipeMethod instructions={instructions} />);
    expect(screen.queryByRole("heading", { name: "Empty" })).not.toBeInTheDocument();
    expect(screen.getByText("Only step.")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("omits the heading for an unnamed section", () => {
    const instructions: RecipeInstruction[] = [
      { "@type": "HowToSection", itemListElement: [{ "@type": "HowToStep", text: "Step." }] },
    ];
    const { container } = render(<RecipeMethod instructions={instructions} />);
    expect(container.querySelector("h3")).not.toBeInTheDocument();
  });
});

describe("RecipeMethod video timestamps", () => {
  const ID = "tpb8D4q7-g4";
  const instructions: RecipeInstruction[] = [
    {
      "@type": "HowToSection",
      name: "Marinate",
      itemListElement: [
        {
          "@type": "HowToStep",
          text: "Grind.",
          url: `https://www.youtube.com/watch?v=${ID}&t=178s`,
        },
        { "@type": "HowToStep", text: "No time.", url: `https://www.youtube.com/watch?v=${ID}` },
        { "@type": "HowToStep", text: "Other video.", url: "https://youtu.be/AAAAAAAAAAA?t=30" },
        { "@type": "HowToStep", text: "No link." },
      ],
    },
    { "@type": "HowToStep", text: "Rest.", url: `https://youtu.be/${ID}?t=1h2m3s` },
  ];

  it("shows m:ss only for steps linking into the embedded video, and seeks on click", async () => {
    const onSeek = vi.fn();
    render(<RecipeMethod instructions={instructions} video={{ videoId: ID, onSeek }} />);

    const buttons = screen.getAllByRole("button", { name: /Play the video from/ });
    expect(buttons.map((b) => b.textContent)).toEqual(["2:58", "1:02:03"]);

    await userEvent.click(screen.getByRole("button", { name: "Play the video from 2:58" }));
    expect(onSeek).toHaveBeenCalledWith(178);
  });

  it("shows no timestamps without an embedded YouTube video", () => {
    render(<RecipeMethod instructions={instructions} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
