import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageAsset } from "common";
import { server } from "../../test/msw/handlers";
import { makeImageAssetFixture } from "../../test/fixtures/image-asset";
import { api } from "@/lib/api";
import { canPreviewLocally, imageFileProblem } from "@/lib/image-asset";
import { ImageUpload } from "./image-upload";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

function renderUpload(initial: ImageAsset | null = null) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <ImageUpload
        label="Cover photo"
        value={value}
        onChange={(asset) => {
          onChange(asset);
          setValue(asset);
        }}
      />
    );
  }
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  render(<Harness />, { wrapper: Wrapper });
  return { onChange };
}

const jpeg = (name = "dinner.jpg", size = 1024) =>
  new File([new Uint8Array(size)], name, { type: "image/jpeg" });

beforeEach(() => {
  toastError.mockReset();
  vi.stubGlobal(
    "URL",
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }),
  );
  server.use(http.get("/api/auth/me", () => HttpResponse.json(null, { status: 401 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("imageFileProblem", () => {
  it("accepts supported images", () => {
    expect(imageFileProblem(jpeg())).toBeNull();
  });

  it("accepts HEIC, including when the browser reports no type", () => {
    expect(imageFileProblem(new File(["x"], "IMG_0001.HEIC", { type: "image/heic" }))).toBeNull();
    expect(imageFileProblem(new File(["x"], "IMG_0001.HEIC", { type: "" }))).toBeNull();
    expect(
      imageFileProblem(new File(["x"], "IMG_0001.HEIC", { type: "application/octet-stream" })),
    ).toBeNull();
  });

  it("rejects other file types and oversized files", () => {
    expect(imageFileProblem(new File(["x"], "notes.pdf", { type: "application/pdf" }))).toMatch(
      /isn't a supported image/,
    );
    expect(imageFileProblem(jpeg("big.jpg", 21 * 1024 * 1024))).toMatch(/under 20 MB/);
  });
});

describe("canPreviewLocally", () => {
  it("previews ordinary images but not HEIC/HEIF", () => {
    expect(canPreviewLocally(jpeg())).toBe(true);
    expect(canPreviewLocally(new File(["x"], "a.heic", { type: "image/heic" }))).toBe(false);
    expect(canPreviewLocally(new File(["x"], "a.HEIF", { type: "" }))).toBe(false);
  });
});

describe("ImageUpload", () => {
  it("uploads a picked photo and shows the stored variants", async () => {
    const user = userEvent.setup();
    let contentType: string | null = null;
    server.use(
      http.post("/api/assets", ({ request }) => {
        // jsdom's File bodies can't be read back inside MSW (the stream aborts),
        // so check the encoding here; the server tests cover the multipart parse.
        contentType = request.headers.get("content-type");
        return HttpResponse.json(makeImageAssetFixture(), { status: 201 });
      }),
    );
    const { onChange } = renderUpload();

    await user.upload(screen.getByLabelText("Cover photo"), jpeg());

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(makeImageAssetFixture()));
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
    const img = await screen.findByRole("img", { name: "Cover photo preview" });
    expect(img).toHaveAttribute("src", "/api/assets/a1/tablet");
    expect(img.getAttribute("srcset")).toContain("/api/assets/a1/web 1920w");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("shows the server's error and keeps the previous value when the upload fails", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("/api/assets", () =>
        HttpResponse.json({ error: "Unsupported image." }, { status: 415 }),
      ),
    );
    const { onChange } = renderUpload();

    await user.upload(screen.getByLabelText("Cover photo"), jpeg());

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Unsupported image."));
    expect(onChange).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Choose photo" })).toBeInTheDocument();
  });

  it("rejects an unsupported file without uploading it", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const upload = vi.fn();
    server.use(http.post("/api/assets", upload));
    renderUpload();

    await user.upload(
      screen.getByLabelText("Cover photo"),
      new File(["%PDF"], "menu.pdf", { type: "application/pdf" }),
    );

    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/isn't a supported image/));
    expect(upload).not.toHaveBeenCalled();
  });

  it("uploads a HEIC photo, showing progress instead of a local preview", async () => {
    const user = userEvent.setup();
    // Hold the upload open at the API layer: jsdom File bodies can't stay pending
    // inside an MSW handler (the request fails with "fetch failed").
    let release!: (asset: ImageAsset) => void;
    const postForm = vi
      .spyOn(api, "postForm")
      .mockImplementation(() => new Promise((resolve) => (release = resolve as never)));
    const { onChange } = renderUpload();

    await user.upload(
      screen.getByLabelText("Cover photo"),
      new File([new Uint8Array(10)], "IMG_0001.HEIC", { type: "image/heic" }),
    );

    expect(await screen.findByText("Uploading…")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    release(makeImageAssetFixture());
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(makeImageAssetFixture()));
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    postForm.mockRestore();
  });

  it("removes the current photo", async () => {
    const user = userEvent.setup();
    const { onChange } = renderUpload(makeImageAssetFixture());

    await user.click(screen.getByRole("button", { name: /Remove/ }));

    expect(onChange).toHaveBeenCalledWith(null);
    expect(screen.getByRole("button", { name: "Choose photo" })).toBeInTheDocument();
  });
});

describe("ImageUpload drag and drop", () => {
  it("highlights while dragging and uploads a dropped photo", async () => {
    server.use(
      http.post("/api/assets", () => HttpResponse.json(makeImageAssetFixture(), { status: 201 })),
    );
    const { onChange } = renderUpload();
    const zone = screen.getByTestId("image-upload-input").parentElement!;

    fireEvent.dragEnter(zone);
    expect(zone.className).toContain("border-primary");
    fireEvent.dragOver(zone);
    fireEvent.dragLeave(zone);
    expect(zone.className).not.toContain("border-primary");

    fireEvent.drop(zone, { dataTransfer: { files: [jpeg()] } });

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(makeImageAssetFixture()));
  });

  it("ignores a drop with no file", () => {
    const upload = vi.fn();
    server.use(http.post("/api/assets", upload));
    renderUpload();
    const zone = screen.getByTestId("image-upload-input").parentElement!;
    fireEvent.drop(zone, { dataTransfer: { files: [] } });
    expect(upload).not.toHaveBeenCalled();
  });
});
