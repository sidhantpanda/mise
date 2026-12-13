import { useMutation } from "@tanstack/react-query";
import type { ImageAsset } from "common";
import { api } from "@/lib/api";

// Uploads one image and returns the stored asset with its resized variants. The
// asset isn't attached to anything yet: send its identifier with whatever uses
// it (e.g. a recipe's `imageAssetId`). Unattached uploads are swept server-side.
export function useUploadImage() {
  return useMutation({
    mutationFn: ({ file, alt }: { file: File; alt?: string }) => {
      const form = new FormData();
      form.append("file", file);
      if (alt) form.append("alt", alt);
      return api.postForm<ImageAsset>("/assets", form);
    },
  });
}
