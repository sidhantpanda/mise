import { NoSuchKey, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// storage.ts reads env once; give each test its own module instance and config.
const env: Record<string, unknown> = {};
vi.mock("../../src/env.js", () => ({ env }));

async function load(config: Record<string, unknown>) {
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, config);
  vi.resetModules();
  return import("../../src/lib/storage.js");
}

const configured = {
  S3_ENDPOINT: "http://storage.invalid:3900",
  S3_REGION: "garage",
  S3_BUCKET: "mise",
  S3_ACCESS_KEY_ID: "GKtest",
  S3_SECRET_ACCESS_KEY: "secret-secret-secret",
  S3_FORCE_PATH_STYLE: true,
};

let send: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  send = vi.spyOn(S3Client.prototype, "send");
});
afterEach(() => {
  send.mockRestore();
});

const s3Error = (status: number) =>
  new S3ServiceException({
    name: "Err",
    $fault: "client",
    $metadata: { httpStatusCode: status },
  });

describe("storage", () => {
  it("is disabled, and refuses to operate, without a bucket", async () => {
    const storage = await load({ S3_REGION: "us-east-1" });
    expect(storage.isStorageEnabled()).toBe(false);
    await expect(storage.checkBucket()).rejects.toThrow(/S3_BUCKET is unset/);
  });

  it("falls back to the SDK credential chain when no key pair is set", async () => {
    const storage = await load({ S3_REGION: "us-east-1", S3_BUCKET: "mise" });
    send.mockResolvedValue({} as never);
    await storage.checkBucket();
    const client = send.mock.contexts[0] as S3Client;
    expect(await client.config.region()).toBe("us-east-1");
  });

  it("maps NoSuchKey and HTTP 404 to null, and rethrows anything else", async () => {
    const storage = await load(configured);
    send.mockRejectedValueOnce(new NoSuchKey({ message: "missing", $metadata: {} }));
    expect(await storage.getObject("a")).toBeNull();
    send.mockRejectedValueOnce(s3Error(404));
    expect(await storage.getObject("b")).toBeNull();
    send.mockRejectedValueOnce(s3Error(403));
    await expect(storage.getObject("c")).rejects.toBeInstanceOf(S3ServiceException);
  });

  it("deletes unique keys in batches of 1000", async () => {
    const storage = await load(configured);
    send.mockResolvedValue({} as never);
    const keys = Array.from({ length: 2500 }, (_, i) => `k${i}`);
    await storage.deleteObjects([...keys, "k0", "k1"]);
    const batches = send.mock.calls.map(
      ([command]: unknown[]) =>
        (command as { input: { Delete: { Objects: unknown[] } } }).input.Delete.Objects.length,
    );
    expect(batches).toEqual([1000, 1000, 500]);
  });
});
