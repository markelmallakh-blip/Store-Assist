import { randomUUID } from "node:crypto";
import { config } from "@/lib/config";
import { readFileBlob, writeFileBlob } from "@/lib/app-store";

/**
 * Generated images. They are served without the dashboard password at /media/<id>.jpg
 * because Shopify and Meta download them from that address when publishing.
 * Ids are random UUIDs, so nobody can list or guess them.
 */

const key = (id: string) => `marketing/media/${id}.jpg`;

export async function saveImage(bytes: Uint8Array) {
  const id = randomUUID();
  await writeFileBlob(key(id), bytes);
  return `/media/${id}.jpg`;
}

export async function readImage(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return readFileBlob(key(id));
}

/** Full public address for a /media path (Shopify and Meta need an absolute https URL). */
export function publicUrl(path: string, origin?: string) {
  if (/^https?:\/\//.test(path)) return path;
  const base = (config.appUrl || origin || "").replace(/\/$/, "");
  if (!base) throw new Error("The dashboard's own web address isn't known, so the image can't be shared. Set APP_URL.");
  return `${base}${path}`;
}
