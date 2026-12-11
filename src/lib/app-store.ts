import { getStore } from "@netlify/blobs";

/**
 * Store Assist's own storage (not Shopify).
 * - On Netlify: Netlify Blobs, shared by everyone using the live site.
 * - Elsewhere (local `next dev`): files in SHOPIFY_FIXTURES_DIR, or `.data/` in the project.
 *   Set NETLIFY_SITE_ID + NETLIFY_AUTH_TOKEN locally to use the live site's blobs instead.
 */

const STORE = "store-assist";

const blobsAvailable = () =>
  Boolean(process.env.NETLIFY_BLOBS_CONTEXT || (process.env.NETLIFY_SITE_ID && process.env.NETLIFY_AUTH_TOKEN));

const blobs = () =>
  process.env.NETLIFY_BLOBS_CONTEXT
    ? getStore({ name: STORE, consistency: "strong" })
    : getStore({ name: STORE, siteID: process.env.NETLIFY_SITE_ID!, token: process.env.NETLIFY_AUTH_TOKEN!, consistency: "strong" });

const localDir = () => process.env.SHOPIFY_FIXTURES_DIR || `${process.cwd()}/.data`;

async function localPath(key: string) {
  const { mkdir } = await import("node:fs/promises");
  const path = `${localDir()}/${key}`;
  await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  return path;
}

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  if (blobsAvailable()) return ((await blobs().get(key, { type: "json" })) as T | null) ?? fallback;
  const { readFile } = await import("node:fs/promises");
  const text = await readFile(await localPath(key), "utf8").catch(() => null);
  return text ? (JSON.parse(text) as T) : fallback;
}

export async function writeJson(key: string, value: unknown) {
  if (blobsAvailable()) return void (await blobs().setJSON(key, value));
  const { writeFile } = await import("node:fs/promises");
  await writeFile(await localPath(key), JSON.stringify(value, null, 2));
}

export async function readFileBlob(key: string): Promise<ArrayBuffer | null> {
  if (blobsAvailable()) return blobs().get(key, { type: "arrayBuffer" });
  const { readFile } = await import("node:fs/promises");
  const buf = await readFile(await localPath(key)).catch(() => null);
  return buf ? new Uint8Array(buf).buffer : null;
}

export async function writeFileBlob(key: string, data: Uint8Array) {
  if (blobsAvailable()) return void (await blobs().set(key, new Uint8Array(data).buffer));
  const { writeFile } = await import("node:fs/promises");
  await writeFile(await localPath(key), data);
}

export async function deleteKey(key: string) {
  if (blobsAvailable()) return blobs().delete(key);
  const { rm } = await import("node:fs/promises");
  await rm(await localPath(key), { force: true });
}

/** Keys that start with `prefix` (e.g. "confirm/order/"). */
export async function listKeys(prefix: string): Promise<string[]> {
  if (blobsAvailable()) {
    const { blobs: list } = await blobs().list({ prefix });
    return list.map((b) => b.key);
  }
  const { readdir } = await import("node:fs/promises");
  const dir = prefix.slice(0, prefix.lastIndexOf("/") + 1);
  const names = await readdir(`${localDir()}/${dir}`).catch(() => [] as string[]);
  return names.map((n) => `${dir}${n}`).filter((k) => k.startsWith(prefix));
}
