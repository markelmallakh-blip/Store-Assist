import { getSettings, getSource, isSingle } from "@/lib/market";
import { bestMatch, indexCompetitor, packCount, type CompetitorItem } from "@/lib/market-match";
import { getCatalog } from "@/lib/shopify/catalog";

/**
 * Recommendations: products the competitors sell that Cupcairo doesn't, grouped across shops
 * (the same product at three shops is one row), with the lowest price first.
 */

export type Offer = {
  competitorId: string;
  competitor: string;
  title: string;
  price: number;
  compareAt: number | null;
  available: boolean;
  url: string;
};

export type Recommendation = {
  id: string;
  title: string;
  vendor: string;
  image: string | null;
  /** Cheapest first. */
  offers: Offer[];
  lowest: number;
  shops: number;
  inStock: boolean;
};

/** Below this similarity, a listing still counts as something we sell: better to hide a maybe than suggest what we have. */
const OURS_THRESHOLD = 0.5;
/** Two shops' listings are the same product above this similarity. */
const SAME_THRESHOLD = 0.7;

let cache: { key: string; list: Recommendation[]; builtAt: string } | null = null;

export async function buildRecommendations() {
  const [settings, catalog] = await Promise.all([getSettings(), getCatalog()]);
  const shopify = settings.competitors.filter((c) => c.kind === "shopify");
  const sources = await Promise.all(shopify.map((c) => getSource(c.id)));
  const cacheKey = [catalog.length, ...shopify.map((c, i) => `${c.id}@${sources[i]?.syncedAt ?? "-"}`)].join("|");
  if (cache?.key === cacheKey) return cache;

  // Everything we sell (active or draft), to rule out what we already have.
  const ours = catalog
    .filter((v) => v.status !== "ARCHIVED" && isSingle(v))
    .map<CompetitorItem>((v) => ({ key: v.id, title: v.name, vendor: v.vendor, price: v.price, compareAt: null, available: true, url: "", sku: v.barcode ?? v.sku }));
  const ourIndex = indexCompetitor(ours);
  const weSell = (item: CompetitorItem) =>
    Boolean(bestMatch({ title: item.title, vendor: item.vendor, codes: [item.sku ?? null] }, ourIndex, { threshold: OURS_THRESHOLD }));

  // Each shop's single products we don't sell.
  const perShop = shopify.map((c, i) => {
    const source = sources[i];
    const items = (source?.items ?? []).filter((item) => item.price > 0 && packCount(item.title) === 1 && !weSell(item));
    return { c, items, index: indexCompetitor(items) };
  });

  // Group the same product across shops: walk the shops in order and attach each listing to an earlier shop's group.
  type Group = { offers: (Offer & { item: CompetitorItem })[] };
  const groups: Group[] = [];
  const groupOf = new Map<string, Group>(); // `${competitorId}|${key}` -> group
  for (let i = 0; i < perShop.length; i++) {
    const { c, items } = perShop[i];
    for (const item of items) {
      const offer = { competitorId: c.id, competitor: c.name, title: item.title, price: item.price, compareAt: item.compareAt, available: item.available, url: item.url, item };
      let group: Group | undefined;
      for (let j = 0; j < i && !group; j++) {
        const match = bestMatch({ title: item.title, vendor: item.vendor, codes: [item.sku ?? null] }, perShop[j].index, { threshold: SAME_THRESHOLD, scanAll: false });
        const g = match && groupOf.get(`${perShop[j].c.id}|${match.item.key}`);
        // One listing per shop in a group (the closest wins; a shop's duplicates stay separate rows).
        if (g && !g.offers.some((o) => o.competitorId === c.id)) group = g;
      }
      if (!group) {
        group = { offers: [] };
        groups.push(group);
      }
      group.offers.push(offer);
      groupOf.set(`${c.id}|${item.key}`, group);
    }
  }

  const list: Recommendation[] = groups.map((g) => {
    const offers = [...g.offers].sort((a, b) => Number(b.available) - Number(a.available) || a.price - b.price);
    const best = offers.find((o) => o.available) ?? offers[0];
    const withPhoto = offers.find((o) => o.item.image);
    return {
      id: `${best.competitorId}|${best.item.key}`,
      title: best.title,
      vendor: best.item.vendor,
      image: withPhoto?.item.image ?? null,
      offers: offers.map((o) => ({ competitorId: o.competitorId, competitor: o.competitor, title: o.title, price: o.price, compareAt: o.compareAt, available: o.available, url: o.url })),
      lowest: Math.min(...offers.filter((o) => o.available).map((o) => o.price), ...(offers.some((o) => o.available) ? [] : offers.map((o) => o.price))),
      shops: new Set(offers.map((o) => o.competitorId)).size,
      inStock: offers.some((o) => o.available),
    };
  });
  // Sold at the most shops first: that's what customers look for; then the cheapest.
  list.sort((a, b) => b.shops - a.shops || Number(b.inStock) - Number(a.inStock) || a.lowest - b.lowest);
  cache = { key: cacheKey, list, builtAt: new Date().toISOString() };
  return cache;
}

const norm = (s: string) => s.toLowerCase();

export async function loadRecommendations(opts: { q?: string; minShops?: number; inStock?: boolean; offset?: number; limit?: number }) {
  const settings = await getSettings();
  const { list } = await buildRecommendations();
  const words = norm(opts.q ?? "").split(/\s+/).filter(Boolean);
  const base = list.filter((r) => (!opts.inStock || r.inStock) && (!words.length || words.every((w) => norm(`${r.title} ${r.vendor}`).includes(w))));
  const filtered = base.filter((r) => r.shops >= (opts.minShops ?? 1));
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.min(200, Math.max(1, opts.limit ?? 60));
  const maxShops = settings.competitors.filter((c) => c.kind === "shopify").length;
  return {
    total: filtered.length,
    countsByShops: Array.from({ length: maxShops }, (_, i) => ({ minShops: i + 1, count: base.filter((r) => r.shops >= i + 1).length })),
    items: filtered.slice(offset, offset + limit),
    offset,
  };
}
