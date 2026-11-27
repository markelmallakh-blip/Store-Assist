import { readJson, writeJson } from "@/lib/app-store";
import { looksLikeBundle } from "@/lib/bundles";
import {
  bestMatch,
  FEED_MAX_PAGES,
  FEED_PAGE_SIZE,
  feedToItems,
  feedUrl,
  indexCompetitor,
  searchItems,
  brandWordsByVendor,
  vendorKey,
  type BrandWords,
  type CompetitorIndex,
  type CompetitorItem,
  type FeedProduct,
} from "@/lib/market-match";
import { adminProductUrl } from "@/lib/shopify/client";
import { getCatalog } from "@/lib/shopify/catalog";
import type { Variant } from "@/lib/types";

/**
 * Market prices: our price next to the same product on competitors' sites.
 * - Shopify competitors: their public /products.json feed is read on every sync and matched by title.
 * - Link competitors (Amazon, noon, anything else): a link + price saved per product; sync re-reads the price from the link.
 * - "Others": free entries per product for any other shop.
 */

export type Competitor = {
  id: string;
  name: string;
  url: string;
  /** shopify = read the whole catalog automatically; link = a link and price per product. */
  kind: "shopify" | "link";
};

export type MarketSettings = { competitors: Competitor[]; tolerancePct: number };

export type Link =
  | { type: "pin"; key: string }
  | { type: "none" }
  | { type: "manual"; price: number | null; url: string | null; updatedAt: string; error?: string | null };

export type OtherPrice = { id: string; name: string; price: number; url: string | null; updatedAt: string };

type Source = { ok: boolean; error: string | null; syncedAt: string; items: CompetitorItem[]; batch?: string };
type Meta = { syncedAt: string | null };

export type Cell = {
  price: number | null;
  compareAt: number | null;
  available: boolean | null;
  url: string | null;
  title: string | null;
  /** auto = matched by title, pin = picked by hand, manual = typed in, none = marked "not sold there". */
  source: "auto" | "pin" | "manual" | "none" | "missing";
  error: string | null;
};

export type BundlePrice = { count: number; price: number; perUnit: number; name: string };

export type MarketRow = {
  variantId: string;
  name: string;
  image: string | null;
  vendor: string;
  sku: string | null;
  status: string;
  adminUrl: string;
  price: number;
  bundles: BundlePrice[];
  cells: Record<string, Cell>;
  others: OtherPrice[];
};

const SETTINGS_KEY = "market/settings.json";
const META_KEY = "market/meta.json";
/** One file per competitor: a big catalog (Cafelax has ~9,000 listings) stays a separate upload. */
const sourceKey = (id: string) => `market/sources/${id.replace(/[^a-z0-9-]/gi, "")}.json`;
const LINKS_KEY = "market/links.json";
const OTHERS_KEY = "market/others.json";

const DEFAULT_SETTINGS: MarketSettings = {
  tolerancePct: 5,
  competitors: [
    { id: "cafelax", name: "Cafelax", url: "https://www.cafelax.com", kind: "shopify" },
    { id: "fengany", name: "Fengany", url: "https://fengany.com", kind: "shopify" },
    { id: "coffeeandcream", name: "Coffee & Cream", url: "https://coffeeandcream.app", kind: "shopify" },
    { id: "thecoffeemarket", name: "The Coffee Market", url: "https://thecoffee-market.com", kind: "shopify" },
    { id: "coffeezone", name: "Coffee Zone", url: "https://coffeezonemisr.com", kind: "shopify" },
    { id: "amazon", name: "Amazon", url: "https://www.amazon.eg", kind: "link" },
    { id: "noon", name: "noon", url: "https://www.noon.com/egypt-en", kind: "link" },
  ],
};

export const getSettings = () => readJson<MarketSettings>(SETTINGS_KEY, DEFAULT_SETTINGS);
export const getMarketMeta = () => readJson<Meta>(META_KEY, { syncedAt: null });
export const getSource = (id: string) => readJson<Source | null>(sourceKey(id), null);
const getLinks = () => readJson<Record<string, Record<string, Link>>>(LINKS_KEY, {});
const getOthers = () => readJson<Record<string, OtherPrice[]>>(OTHERS_KEY, {});

// ---------------------------------------------------------------------------
// Reading competitors
// ---------------------------------------------------------------------------

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(url: string, accept: string, tries = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { headers: { "user-agent": UA, accept, "accept-language": "en-US,en;q=0.9,ar;q=0.8" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if ((res.status === 429 || res.status >= 500) && i < tries - 1) {
      await sleep(1500 * (i + 1));
      continue;
    }
    return res;
  }
}

const origin = (url: string) => new URL(url.includes("://") ? url : `https://${url}`).origin;

/** Every product variant in a Shopify store's public catalog (server side; the browser does the same in the page). */
export async function readShopifyCatalog(siteUrl: string): Promise<CompetitorItem[]> {
  const base = origin(siteUrl);
  const items: CompetitorItem[] = [];
  for (let page = 1; page <= FEED_MAX_PAGES; page++) {
    const res = await fetchWithRetry(feedUrl(base, page), "application/json");
    if (!res.ok) throw new Error(`${base} answered ${res.status}`);
    const data = (await res.json().catch(() => null)) as { products?: FeedProduct[] } | null;
    if (!data?.products) throw new Error(`${base} has no public product feed`);
    items.push(...feedToItems(base, data.products));
    if (data.products.length < FEED_PAGE_SIZE) break;
    await sleep(400);
  }
  return items;
}

/** Best-effort price from a product page (Amazon, noon, or any shop): structured data first, then common markup. */
export async function readPriceFromPage(url: string): Promise<number> {
  const res = await fetchWithRetry(url, "text/html,application/xhtml+xml", 2);
  if (!res.ok) throw new Error(`The page answered ${res.status}`);
  const html = await res.text();
  const num = (s: string | undefined) => {
    const n = Number(String(s ?? "").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const found = findOfferPrice(JSON.parse(m[1]));
      if (found) return found;
    } catch {
      // malformed JSON-LD: try the next block
    }
  }
  const patterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:product:price:amount|og:price:amount|price)["'][^>]+content=["']([\d.,]+)["']/i,
    /<meta[^>]+content=["']([\d.,]+)["'][^>]+(?:property|name|itemprop)=["'](?:product:price:amount|og:price:amount|price)["']/i,
    /class="a-offscreen">\s*(?:EGP|ج\.م\.?)?\s*([\d.,]+)/i, // Amazon
    /"priceAmount"\s*:\s*([\d.]+)/, // Amazon
    /"sale_price"\s*:\s*"?([\d.]+)/, // noon
    /"price"\s*:\s*"?([\d.]+)"?\s*,\s*"(?:currency|sale_price|priceCurrency)/, // noon and others
  ];
  for (const p of patterns) {
    const n = num(html.match(p)?.[1]);
    if (n) return n;
  }
  if (/captcha|robot check|automated access/i.test(html)) throw new Error("The site asked for a captcha, so the price can't be read automatically");
  throw new Error("No price found on the page");
}

function findOfferPrice(node: unknown): number | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const p = findOfferPrice(n);
      if (p) return p;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  for (const key of ["price", "lowPrice"]) {
    const n = Number(String(o[key] ?? "").replace(/[^\d.]/g, ""));
    if (o[key] != null && n > 0) return n;
  }
  for (const key of ["offers", "@graph", "mainEntity"]) {
    const p = findOfferPrice(o[key]);
    if (p) return p;
  }
  return null;
}

/** Does this site expose a Shopify product feed? Used when a competitor is added. */
export async function detectKind(url: string): Promise<Competitor["kind"]> {
  try {
    const res = await fetchWithRetry(`${origin(url)}/products.json?limit=1`, "application/json");
    const data = res.ok ? ((await res.json().catch(() => null)) as { products?: unknown[] } | null) : null;
    return Array.isArray(data?.products) ? "shopify" : "link";
  } catch {
    return "link";
  }
}

async function inBatches<T>(list: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn));
}

/**
 * Save one competitor's catalog as read by the Sync button in the browser.
 * Shopify blocks most servers from these feeds, but not a shopper's browser.
 */
export async function saveBrowserRead(competitorId: string, items: CompetitorItem[], part?: { batch: string; index: number }) {
  const settings = await getSettings();
  const c = settings.competitors.find((x) => x.id === competitorId && x.kind === "shopify");
  if (!c) throw new Error("Unknown competitor");
  const clean = (Array.isArray(items) ? items : []).map(cleanItem).filter((i) => i !== null);
  if (!clean.length) throw new Error(`Nothing was read from ${c.name}`);
  // Big catalogs arrive in parts (hosts cap an upload at a few MB): later parts of the same batch are appended.
  const previous = part && part.index > 0 ? await getSource(c.id) : null;
  const all = previous?.batch === part?.batch ? [...(previous?.items ?? []), ...clean] : clean;
  await writeJson(sourceKey(c.id), { ok: true, error: null, syncedAt: new Date().toISOString(), items: all, batch: part?.batch } satisfies Source);
  return all.length;
}

/** Record that the browser couldn't read a competitor, keeping its last good prices. */
async function markFailed(c: Competitor, error: string) {
  const old = await getSource(c.id);
  await writeJson(sourceKey(c.id), { ok: false, error, syncedAt: old?.syncedAt ?? new Date().toISOString(), items: old?.items ?? [] } satisfies Source);
}

/**
 * Finish a sync: read the Shopify competitors the browser didn't (the daily job reads them all here),
 * and re-read the prices of saved Amazon/noon/other links.
 */
export async function syncMarket(opts: { readByBrowser?: string[]; browserErrors?: Record<string, string> } = {}) {
  const settings = await getSettings();
  const now = new Date().toISOString();
  const done = new Set(opts.readByBrowser ?? []);
  const failed: string[] = [];

  await Promise.all(
    settings.competitors
      .filter((c) => c.kind === "shopify" && !done.has(c.id))
      .map(async (c) => {
        try {
          await writeJson(sourceKey(c.id), { ok: true, error: null, syncedAt: now, items: await readShopifyCatalog(c.url) } satisfies Source);
        } catch (e) {
          // Keep the last good prices; say why they weren't refreshed (the browser's reason first, if it tried).
          const reason = opts.browserErrors?.[c.id] ?? (e instanceof Error ? e.message : String(e));
          await markFailed(c, reason);
          failed.push(`${c.name}: ${reason}`);
        }
      }),
  );

  // Saved product links (Amazon, noon, …): re-read each page's price.
  const links = await getLinks();
  const jobs: { link: Extract<Link, { type: "manual" }> }[] = [];
  for (const perCompetitor of Object.values(links)) {
    for (const link of Object.values(perCompetitor)) if (link.type === "manual" && link.url) jobs.push({ link });
  }
  await inBatches(jobs, 4, async ({ link }) => {
    try {
      link.price = await readPriceFromPage(link.url!);
      link.updatedAt = now;
      link.error = null;
    } catch (e) {
      link.error = e instanceof Error ? e.message : String(e);
    }
  });
  if (jobs.length) await writeJson(LINKS_KEY, links);
  await writeJson(META_KEY, { syncedAt: now } satisfies Meta);

  return {
    syncedAt: now,
    failed,
    linksRefreshed: jobs.filter((j) => !j.link.error).length,
    linksFailed: jobs.filter((j) => j.link.error).length,
  };
}

/** Items sent by the browser: keep only the known fields, with sane types. */
function cleanItem(i: CompetitorItem): CompetitorItem | null {
  const price = Number(i?.price);
  if (!i || typeof i.key !== "string" || typeof i.title !== "string" || !(price > 0)) return null;
  const url = typeof i.url === "string" && /^https?:\/\//.test(i.url) ? i.url : "";
  return {
    key: i.key.slice(0, 80),
    title: i.title.slice(0, 300),
    vendor: String(i.vendor ?? "").slice(0, 120),
    price,
    compareAt: Number(i.compareAt) > price ? Number(i.compareAt) : null,
    available: Boolean(i.available),
    url: url.slice(0, 500),
    sku: typeof i.sku === "string" ? i.sku.slice(0, 60) : null,
    image: typeof i.image === "string" && /^https:\/\/[^/]*(shopify|cdn)/.test(i.image) ? i.image.slice(0, 400) : null,
  };
}

// ---------------------------------------------------------------------------
// Building the page
// ---------------------------------------------------------------------------

/** Matching indexes per competitor, rebuilt only when that competitor's prices change. */
const indexCache = new Map<string, { syncedAt: string; index: CompetitorIndex; byKey: Map<string, CompetitorItem> }>();

export function indexFor(id: string, source: Source | null) {
  if (!source) return null;
  const hit = indexCache.get(id);
  if (hit && hit.syncedAt === source.syncedAt && hit.byKey.size === source.items.length) return hit;
  const built = { syncedAt: source.syncedAt, index: indexCompetitor(source.items), byKey: new Map(source.items.map((i) => [i.key, i])) };
  indexCache.set(id, built);
  return built;
}

/** The single products we sell (bundles appear as prices on their single's row). */
export const isSingle = (v: Variant) => !v.components && !looksLikeBundle(v);

/** For each single, the bundles made only of that single: "Bundle of 2 — 1,130 EGP". */
function bundlePrices(catalog: Variant[]) {
  const out = new Map<string, BundlePrice[]>();
  for (const v of catalog) {
    if (!v.components?.length || v.status !== "ACTIVE") continue;
    const ids = new Set(v.components.map((c) => c.variantId));
    if (ids.size !== 1) continue;
    const count = v.components.reduce((n, c) => n + c.qty, 0);
    if (count < 2) continue;
    const id = [...ids][0];
    const list = out.get(id) ?? [];
    if (!list.some((b) => b.count === count && b.price === v.price)) list.push({ count, price: v.price, perUnit: Math.round((v.price / count) * 100) / 100, name: v.name });
    out.set(id, list.sort((a, b) => a.count - b.count));
  }
  return out;
}

export async function loadMarket() {
  const [catalog, settings, meta, links, others] = await Promise.all([getCatalog(), getSettings(), getMarketMeta(), getLinks(), getOthers()]);
  const sourceList = await Promise.all(settings.competitors.map((c) => (c.kind === "shopify" ? getSource(c.id) : null)));
  const sources = new Map(settings.competitors.map((c, i) => [c.id, sourceList[i]]));
  const indexed = new Map(settings.competitors.map((c) => [c.id, indexFor(c.id, sources.get(c.id) ?? null)]));
  const bundles = bundlePrices(catalog);
  const singles = catalog.filter((v) => isSingle(v) && v.status !== "ARCHIVED");
  const brandWords = brandWordsByVendor(singles.map((v) => ({ title: v.name, vendor: v.vendor })));

  const rows: MarketRow[] = singles.map((v) => {
      const cells: Record<string, Cell> = {};
      for (const c of settings.competitors) {
        const link = links[v.id]?.[c.id];
        cells[c.id] = cellFor(v, c, link, indexed.get(c.id)?.index, indexed.get(c.id)?.byKey, brandWords.get(vendorKey(v.vendor)));
      }
      return {
        variantId: v.id,
        name: v.name,
        image: v.image,
        vendor: v.vendor,
        sku: v.sku,
        status: v.status,
        adminUrl: adminProductUrl(v.productId),
        price: v.price,
        bundles: bundles.get(v.id) ?? [],
        cells,
        others: others[v.id] ?? [],
      };
    });
  rows.sort((a, b) => a.name.localeCompare(b.name));

  const unmappedBundles = catalog.filter((v) => v.status === "ACTIVE" && !v.components && looksLikeBundle(v)).length;

  return {
    syncedAt: meta.syncedAt,
    settings,
    sources: Object.fromEntries(
      settings.competitors.map((c) => {
        const s = sources.get(c.id);
        return [c.id, s ? { ok: s.ok, error: s.error, syncedAt: s.syncedAt, count: s.items.length } : null];
      }),
    ),
    unmappedBundles,
    rows,
  };
}

const EMPTY: Cell = { price: null, compareAt: null, available: null, url: null, title: null, source: "missing", error: null };

function cellFor(
  v: Variant,
  c: Competitor,
  link: Link | undefined,
  index: CompetitorIndex | undefined,
  byKey: Map<string, CompetitorItem> | undefined,
  brandWords: BrandWords | undefined,
): Cell {
  if (link?.type === "none") return { ...EMPTY, source: "none" };
  if (link?.type === "manual") return { ...EMPTY, price: link.price, url: link.url, source: "manual", error: link.error ?? null };
  const fromItem = (item: CompetitorItem, source: Cell["source"]): Cell => ({
    price: item.price,
    compareAt: item.compareAt,
    available: item.available,
    url: item.url,
    title: item.title,
    source,
    error: null,
  });
  if (link?.type === "pin") {
    const item = byKey?.get(link.key);
    return item ? fromItem(item, "pin") : { ...EMPTY, source: "pin", error: "This listing is gone from their site. Pick it again." };
  }
  if (c.kind !== "shopify" || !index) return EMPTY;
  const match = bestMatch({ title: v.name, vendor: v.vendor, brandWords, codes: [v.barcode, v.sku] }, index);
  return match ? fromItem(match.item, "auto") : EMPTY;
}

// ---------------------------------------------------------------------------
// Edits
// ---------------------------------------------------------------------------

export async function searchCompetitor(competitorId: string, query: string) {
  const hit = indexFor(competitorId, await getSource(competitorId));
  return hit ? searchItems(query, hit.index) : [];
}

/** Set (or clear, with null) how one product is priced at one competitor. */
export async function setLink(variantId: string, competitorId: string, link: Link | null) {
  const links = await getLinks();
  const perCompetitor = { ...(links[variantId] ?? {}) };
  if (link) perCompetitor[competitorId] = link;
  else delete perCompetitor[competitorId];
  if (Object.keys(perCompetitor).length) links[variantId] = perCompetitor;
  else delete links[variantId];
  await writeJson(LINKS_KEY, links);
}

export async function setOthers(variantId: string, entries: OtherPrice[]) {
  const others = await getOthers();
  if (entries.length) others[variantId] = entries;
  else delete others[variantId];
  await writeJson(OTHERS_KEY, others);
}

export async function saveSettings(next: MarketSettings) {
  await writeJson(SETTINGS_KEY, next);
}
