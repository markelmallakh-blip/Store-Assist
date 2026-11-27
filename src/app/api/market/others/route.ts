import { randomUUID } from "node:crypto";
import { handle } from "@/lib/api";
import { setOthers } from "@/lib/market";

/** Replace the "Others" prices for one product (any shop that isn't a column). */
export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as { variantId: string; entries: { id?: string; name: string; price: number; url?: string | null }[] };
  if (!body.variantId) throw new Error("Missing product");
  const now = new Date().toISOString();
  const entries = (body.entries ?? []).map((e) => {
    const name = String(e.name ?? "").trim();
    const price = Number(e.price);
    const url = e.url?.trim() || null;
    if (!name) throw new Error("Each price needs the shop's name");
    if (!(price > 0)) throw new Error(`Enter a price for ${name}`);
    if (url && !/^https?:\/\//i.test(url)) throw new Error("Links must start with http:// or https://");
    return { id: e.id || randomUUID(), name, price, url, updatedAt: now };
  });
  await setOthers(body.variantId, entries);
  return { ok: true };
});
