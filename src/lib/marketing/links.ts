import { randomUUID } from "node:crypto";
import { readJson, writeJson } from "@/lib/app-store";
import type { QuickLink } from "./types";

/** Saved shortcuts on the Marketing page: ad managers, campaigns, reports, other ad platforms. */

const KEY = "marketing/links.json";

export async function listLinks() {
  return readJson<QuickLink[]>(KEY, []);
}

export async function addLink(input: { title: string; url: string; platform: string }) {
  const url = input.url.trim();
  if (!/^https?:\/\//i.test(url)) throw new Error("The link must start with http:// or https://");
  const title = input.title.trim() || new URL(url).hostname.replace(/^www\./, "");
  const link: QuickLink = { id: randomUUID(), title: title.slice(0, 80), url, platform: input.platform.trim().slice(0, 30) || "Other", addedAt: new Date().toISOString() };
  const list = [...(await listLinks()), link];
  await writeJson(KEY, list);
  return list;
}

export async function removeLink(id: string) {
  const list = (await listLinks()).filter((l) => l.id !== id);
  await writeJson(KEY, list);
  return list;
}
