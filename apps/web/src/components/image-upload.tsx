import { useRef, useState } from "react";
import { ImagePlus, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ACCEPTED_IMAGE_EXTENSIONS, ACCEPTED_IMAGE_TYPES, type ImageAsset } from "common";
import { Button } from "@/components/ui/button";
import { WriteGuard } from "@/components/write-guard";
import { useUploadImage } from "@/hooks/mutations";
import {
  MAX_IMAGE_UPLOAD_MB,
  assetImageProps,
  canPreviewLocally,
  imageFileProblem,
} from "@/lib/image-asset";
import { cn } from "@/lib/utils";

/**
 * Picks and uploads one image, then reports the stored asset. Self-contained and
 * not recipe-specific: anything that holds an `imageAssetId` can use it. The
 * caller owns the value; attaching it happens when the caller saves.
 */
export function ImageUpload({
  value,
  onChange,
  label = "Photo",
  sizes = "(min-width: 1024px) 50vw, 100vw",
  className,
}: {
  value: ImageAsset | null;
  onChange: (asset: ImageAsset | null) => void;
  /** Accessible name for the picker, e.g. "Cover photo". */
  label?: string;
  /** Rendered width of the preview, for picking a variant. */
  sizes?: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const upload = useUploadImage();

  const pick = () => inputRef.current?.click();

  const start = async (file: File | undefined) => {
    if (!file || upload.isPending) return;
    const problem = imageFileProblem(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    // Show the picked file immediately where the browser can render it; the
    // server's variants replace it.
    const preview = canPreviewLocally(file) ? URL.createObjectURL(file) : null;
    setLocalPreview(preview);
    try {
      const asset = await upload.mutateAsync({ file });
      onChange(asset);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't upload that photo");
    } finally {
      if (preview) URL.revokeObjectURL(preview);
      setLocalPreview(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const uploading = upload.isPending;
  const shown = localPreview ? { src: localPreview } : value ? assetImageProps(value, sizes) : null;

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-dashed bg-secondary/40 transition",
        dragging ? "border-primary bg-primary/5" : "border-border",
        shown && "border-solid",
        className,
      )}
      onDragEnter={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        e.preventDefault();
        setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void start(e.dataTransfer.files[0]);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={[...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_IMAGE_EXTENSIONS].join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-label={label}
        data-testid="image-upload-input"
        onChange={(e) => void start(e.target.files?.[0])}
      />

      {shown ? (
        <div className="relative aspect-16/10">
          <img
            {...shown}
            alt={value?.alt || `${label} preview`}
            className="absolute inset-0 h-full w-full object-cover"
          />
          {uploading ? (
            <div className="absolute inset-0 grid place-items-center bg-background/60 backdrop-blur-[2px]">
              <span className="inline-flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm shadow-sm">
                <Loader2 className="size-4 animate-spin" /> Uploading…
              </span>
            </div>
          ) : (
            <div className="absolute bottom-2 right-2 flex gap-2">
              <WriteGuard side="top">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={pick}
                  className="rounded-full bg-card/90 backdrop-blur"
                >
                  <RefreshCw /> Replace
                </Button>
              </WriteGuard>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => onChange(null)}
                className="rounded-full bg-card/90 backdrop-blur hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 /> Remove
              </Button>
            </div>
          )}
        </div>
      ) : uploading ? (
        <div className="grid aspect-16/10 place-items-center p-6 text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm shadow-sm">
            <Loader2 className="size-4 animate-spin" /> Uploading…
          </span>
        </div>
      ) : (
        <div className="grid aspect-16/10 place-items-center p-6 text-center">
          <div>
            <div className="mx-auto grid size-12 place-items-center rounded-full bg-card text-foreground">
              <ImagePlus className="size-6" />
            </div>
            <p className="mt-3 text-sm font-medium">Drop a photo here</p>
            <p className="mt-1 text-xs text-muted-foreground">
              JPEG, PNG, HEIC, WebP or AVIF · up to {MAX_IMAGE_UPLOAD_MB} MB
            </p>
            <WriteGuard side="top">
              <Button
                type="button"
                variant="outline"
                onClick={pick}
                className="mt-4 rounded-full px-5"
              >
                Choose photo
              </Button>
            </WriteGuard>
          </div>
        </div>
      )}
    </div>
  );
}
