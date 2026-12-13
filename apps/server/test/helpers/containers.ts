import { randomBytes } from "node:crypto";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";

const MEILI_MASTER_KEY = "test-meili-master-key";

export type TestStorage = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export type TestInfra = {
  databaseUrl: string;
  meiliUrl: string;
  meiliMasterKey: string;
  storage: TestStorage;
  teardown: () => Promise<void>;
};

const GARAGE_REGION = "garage";
const GARAGE_BUCKET = "mise-test";

// Same single-node layout as compose.yml's Garage, with ephemeral storage.
const GARAGE_CONFIG = `
metadata_dir = "/tmp/garage/meta"
data_dir = "/tmp/garage/data"
db_engine = "sqlite"
replication_factor = 1
rpc_bind_addr = "[::]:3901"
rpc_public_addr = "127.0.0.1:3901"

[s3_api]
s3_region = "${GARAGE_REGION}"
api_bind_addr = "[::]:3900"
`;

// Boots Garage (the object store compose.yml bundles) with freshly generated
// credentials. --default-bucket creates the bucket and key asynchronously after
// the S3 API starts listening, so readiness is "HeadBucket succeeds", polled.
async function startGarage(): Promise<{ container: StartedTestContainer; storage: TestStorage }> {
  const storage = {
    region: GARAGE_REGION,
    bucket: GARAGE_BUCKET,
    accessKeyId: `GK${randomBytes(12).toString("hex")}`,
    secretAccessKey: randomBytes(32).toString("hex"),
  };
  const container = await new GenericContainer("dxflrs/garage:v2.6.0")
    .withCommand(["/garage", "server", "--single-node", "--default-bucket"])
    .withEnvironment({
      GARAGE_RPC_SECRET: randomBytes(32).toString("hex"),
      GARAGE_DEFAULT_BUCKET: storage.bucket,
      GARAGE_DEFAULT_ACCESS_KEY: storage.accessKeyId,
      GARAGE_DEFAULT_SECRET_KEY: storage.secretAccessKey,
    })
    .withCopyContentToContainer([{ content: GARAGE_CONFIG, target: "/etc/garage.toml" }])
    .withExposedPorts(3900)
    // The image is FROM scratch (no shell), so Testcontainers' default
    // listening-port probe can't run inside it; wait on Garage's own log line.
    .withWaitStrategy(Wait.forLogMessage(/Creating default bucket/))
    .withStartupTimeout(60_000)
    .start();

  const endpoint = `http://${container.getHost()}:${container.getMappedPort(3900)}`;
  const client = new S3Client({
    endpoint,
    region: storage.region,
    forcePathStyle: true,
    credentials: { accessKeyId: storage.accessKeyId, secretAccessKey: storage.secretAccessKey },
  });
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      await client.send(new HeadBucketCommand({ Bucket: storage.bucket }));
      break;
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  client.destroy();
  return { container, storage: { endpoint, ...storage } };
}

// Boots a throwaway Postgres + Meilisearch + Garage for the integration suite. Called once
// from globalSetup, never from a per-test helper — a contributor with Docker needs
// zero manual setup, and every integration file shares this one pair of containers
// (see fileParallelism: false in vitest.config.ts).
export async function startTestInfra(): Promise<TestInfra> {
  const postgres: StartedPostgreSqlContainer = await new PostgreSqlContainer("postgres:16")
    .withDatabase("mise_test")
    .withUsername("mise_test")
    .withPassword("mise_test")
    .start();

  const meilisearch: StartedTestContainer = await new GenericContainer("getmeili/meilisearch:v1.11")
    .withEnvironment({ MEILI_MASTER_KEY: MEILI_MASTER_KEY, MEILI_NO_ANALYTICS: "true" })
    .withExposedPorts(7700)
    .withWaitStrategy(Wait.forHttp("/health", 7700).forStatusCode(200))
    .withStartupTimeout(60_000)
    .start();

  const meiliUrl = `http://${meilisearch.getHost()}:${meilisearch.getMappedPort(7700)}`;
  const garage = await startGarage();

  return {
    databaseUrl: postgres.getConnectionUri(),
    meiliUrl,
    meiliMasterKey: MEILI_MASTER_KEY,
    storage: garage.storage,
    teardown: async () => {
      await Promise.all([postgres.stop(), meilisearch.stop(), garage.container.stop()]);
    },
  };
}
