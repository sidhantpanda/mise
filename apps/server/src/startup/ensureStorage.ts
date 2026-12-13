import { pruneOrphanAssets } from "../lib/assets.js";
import { checkBucket, isStorageEnabled } from "../lib/storage.js";

const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * On startup, check that the configured bucket is reachable, then sweep
 * abandoned uploads now and every few hours. Best-effort like search: a missing or
 * unreachable store never blocks boot — uploads report an error until it's back.
 */
export async function ensureStorage(): Promise<void> {
  if (!isStorageEnabled()) {
    console.log("S3_BUCKET is not set — image uploads are disabled.");
    return;
  }
  try {
    await checkBucket();
    console.log("Object storage ready.");
  } catch (err) {
    console.warn("Could not reach the object storage bucket (image uploads may fail):", err);
  }

  const prune = () =>
    pruneOrphanAssets()
      .then((removed) => {
        if (removed > 0) console.log(`Removed ${removed} unused uploaded image(s).`);
      })
      .catch((err) => console.warn("Could not prune unused uploads:", err));
  void prune();
  // unref() so the timer never keeps the process (or a test run) alive.
  setInterval(prune, PRUNE_INTERVAL_MS).unref();
}
