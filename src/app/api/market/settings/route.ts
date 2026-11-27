import { handle } from "@/lib/api";
import { detectKind, getSettings, saveSettings, type Competitor } from "@/lib/market";

/** Save the competitor columns and the "same price" range. New sites are checked for a Shopify feed. */
export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as { competitors: { id?: string; name: string; url: string }[]; tolerancePct: number };
  const current = await getSettings();
  const known = new Map(current.competitors.map((c) => [c.id, c]));
  const used = new Set<string>();
  const competitors: Competitor[] = [];
  for (const c of body.competitors ?? []) {
    const name = String(c.name ?? "").trim();
    let url = String(c.url ?? "").trim();
    if (!name) throw new Error("Each competitor needs a name");
    if (!url) throw new Error(`Enter ${name}'s website`);
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try {
      url = new URL(url).toString().replace(/\/$/, "");
    } catch {
      throw new Error(`${name}'s website doesn't look like a web address`);
    }
    const old = c.id ? known.get(c.id) : undefined;
    const kind = old && old.url === url ? old.kind : await detectKind(url);
    let id = old?.id ?? (name.toLowerCase().replace(/[^a-z0-9]+/g, "") || "site");
    while (used.has(id) || (!old && known.has(id))) id = `${id}-2`;
    used.add(id);
    competitors.push({ id, name, url, kind });
  }
  const tolerancePct = Math.min(50, Math.max(0, Number(body.tolerancePct) || 0));
  await saveSettings({ competitors, tolerancePct });
  return { ok: true, competitors };
});
