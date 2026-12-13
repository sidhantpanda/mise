import type { Readable } from "node:stream";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { env } from "../env.js";

// Thin wrapper over any S3-compatible object store (Garage in the bundled
// compose.yml; AWS S3, R2, MinIO, … via env). Everything Mise stores here is
// addressed by key and served back through the API (see routes/assets.ts), so the
// bucket stays private and needs no public-read policy or CORS configuration.

let client: S3Client | undefined;

export function isStorageEnabled(): boolean {
  return Boolean(env.S3_BUCKET);
}

function bucket(): string {
  if (!env.S3_BUCKET) throw new Error("Object storage is not configured (S3_BUCKET is unset)");
  return env.S3_BUCKET;
}

function s3(): S3Client {
  client ??= new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials:
      env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
        ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
        : undefined,
    // Only checksum when the operation requires it. The SDK's default (always
    // send CRC32 trailers) is still unsupported by several S3-compatible stores.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return client;
}

/** Confirms the bucket exists and the credentials can reach it. */
export async function checkBucket(): Promise<void> {
  await s3().send(new HeadBucketCommand({ Bucket: bucket() }));
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
      ContentLength: body.length,
    }),
  );
}

export type StoredObject = {
  body: Readable;
  contentType?: string;
  contentLength?: number;
  etag?: string;
  lastModified?: Date;
};

/** Streams an object, or returns null when the key doesn't exist. */
export async function getObject(key: string): Promise<StoredObject | null> {
  try {
    const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    return {
      body: res.Body as Readable,
      contentType: res.ContentType,
      contentLength: res.ContentLength,
      etag: res.ETag,
      lastModified: res.LastModified,
    };
  } catch (err) {
    if (err instanceof NoSuchKey) return null;
    if (err instanceof S3ServiceException && err.$metadata.httpStatusCode === 404) return null;
    throw err;
  }
}

/** Deletes keys in batches; missing keys are not an error. */
export async function deleteObjects(keys: string[]): Promise<void> {
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += 1000) {
    const batch = unique.slice(i, i + 1000);
    await s3().send(
      new DeleteObjectsCommand({
        Bucket: bucket(),
        Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
      }),
    );
  }
}
