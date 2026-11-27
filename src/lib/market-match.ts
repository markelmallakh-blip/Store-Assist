/**
 * Matching our products to the same product on a competitor's site, by title.
 * Pure functions (no I/O) so the page can be recomputed cheaply after every sync or edit.
 */

export type CompetitorItem = {
  /** Stable key inside one competitor: "<product id>:<variant id>". */
  key: string;
  title: string;
  vendor: string;
  price: number;
  compareAt: number | null;
  available: boolean;
  url: string;
  /** Their SKU; many shops use the barcode, which identifies the product exactly. */
  sku?: string | null;
  /** Small product photo. */
  image?: string | null;
};

// ---------------------------------------------------------------------------
// Shopify's public product feed (/products.json), read by the browser or the server
// ---------------------------------------------------------------------------

export const FEED_PAGE_SIZE = 250;
export const FEED_MAX_PAGES = 40;
export const feedUrl = (base: string, page: number) => `${base}/products.json?limit=${FEED_PAGE_SIZE}&page=${page}`;

export type FeedProduct = {
  id: number;
  title: string;
  handle: string;
  vendor: string;
  variants: {
    id: number;
    title: string;
    price: string;
    compare_at_price: string | null;
    available: boolean;
    sku?: string | null;
    featured_image?: { src: string } | null;
  }[];
  images?: { src: string }[];
};

/** Shopify CDN photo resized to a thumbnail. */
function thumb(src: string | undefined) {
  if (!src) return null;
  return `${src}${src.includes("?") ? "&" : "?"}width=160`;
}

/** One item per variant, with a link straight to it. */
export function feedToItems(base: string, products: FeedProduct[]): CompetitorItem[] {
  return products.flatMap((p) =>
    p.variants.map((v) => {
      const variantTitle = v.title && v.title !== "Default Title" ? v.title : "";
      const price = Number(v.price);
      const compareAt = Number(v.compare_at_price);
      return {
        key: `${p.id}:${v.id}`,
        title: variantTitle ? `${p.title} — ${variantTitle}` : p.title,
        vendor: p.vendor ?? "",
        price,
        compareAt: compareAt > price ? compareAt : null,
        available: Boolean(v.available),
        url: `${base}/products/${p.handle}${p.variants.length > 1 ? `?variant=${v.id}` : ""}`,
        sku: v.sku?.trim() || null,
        image: thumb(v.featured_image?.src ?? p.images?.[0]?.src),
      };
    }),
  );
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

const ARABIC_DIGITS = /[٠-٩]/g;

/** Words that say nothing about which product it is. */
const STOP_WORDS = [
  "the", "a", "an", "of", "and", "with", "for", "from", "in", "by", "x", "pack", "packs", "piece", "pieces", "pcs",
  "can", "jar", "box", "bag", "pouch", "vacuum", "new", "original", "imported", "best", "before", "default", "title",
  "nespresso", "compatible", "coffee", "قهوة", "بن", "جرام", "جم", "egypt", "egp",
];

/**
 * Arabic words in our titles and the English the competitors use, so "محمد أفندي - قهوة تركي - 250 جرام"
 * meets "Mehmet Efendi Turkish Ground Coffee 250g". Keys are written as `normalize` leaves them.
 */
const ARABIC: Record<string, string> = {
  تركي: "turkish", فرنساوي: "french", فرنسي: "french", سادة: "plain", ساده: "plain", محوج: "cardamom", هيل: "cardamom",
  فاتح: "light", وسط: "medium", غامق: "dark", بندق: "hazelnut", شيكولاتة: "chocolate", شيكولاته: "chocolate", شوكولاتة: "chocolate",
  شوكولاته: "chocolate", محمص: "roasted", لوز: "almond", كاجو: "cashew", فستق: "pistachio", كلاسيك: "classic", مطحون: "ground",
  محمد: "mehmet", افندي: "efendi", ابو: "abu", عوف: "auf", العميد: "ameed", عميد: "ameed", الندى: "nada", الندي: "nada", ندى: "nada",
  كافيين: "caffeine", اسبريسو: "espresso", كابتشينو: "cappuccino", نسكافيه: "nescafe",
};
const arabicWord = (t: string) => ARABIC[t] ?? (t.startsWith("بال") ? ARABIC[t.slice(3)] : undefined) ?? (t.startsWith("ال") ? ARABIC[t.slice(2)] : undefined) ?? t;
const hasArabic = (s: string) => /[\u0600-\u06ff]/.test(s);

/** Product forms that must agree: a capsule box is not a bag of beans. */
const FORMS: Record<string, string> = {
  capsule: "capsule", capsules: "capsule", caps: "capsule", pods: "capsule", pod: "capsule", كبسولة: "capsule", كبسولات: "capsule",
  ground: "ground", powder: "ground", مطحون: "ground",
  beans: "beans", bean: "beans", حبوب: "beans",
  instant: "instant", سريعة: "instant",
  sauce: "sauce", spread: "spread", syrup: "syrup", bar: "bar",
};

/** Words that must be on both sides or neither: a decaf is not the regular, a Vertuo pod doesn't fit an Original machine. */
const FLAGS = ["decaf", "decaffeinato", "dek", "unsweetened", "sugar", "skinny", "خالية", "vertuo", "dolce gusto"];

export function normalize(s: string) {
  return s
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase()
    // Arabic first: NFKD would split "أ" into "ا" plus a separate hamza mark and break the word.
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/ة(?=[^\u0600-\u06ff]|$)/g, "ه")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[._]/g, " ");
}

const STOP = new Set(STOP_WORDS.map((w) => normalize(w)));

type Measures = { grams: number | null; ml: number | null; count: number | null };

/** Pull the size out of a title: weight, volume and capsule/sachet count. */
export function measures(title: string): Measures {
  const s = normalize(title);
  let grams: number | null = null;
  let ml: number | null = null;
  let count: number | null = null;
  const kg = s.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilo|كيلو)\b/);
  // "16g Protein - 50g": a nutrition figure isn't the pack size, so skip weights followed by a nutrient.
  const weights = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(?:g|gm|gr|grams?|gms|جرام|جم|غ)(?![a-z])(?!\s*(?:of\s+)?(?:proteins?|protien|sugar|fat|carbs?|fiber))/g)];
  const g = weights.at(-1);
  if (kg) grams = Math.round(Number(kg[1]) * 1000);
  else if (g) grams = Math.round(Number(g[1]));
  const l = s.match(/(\d+(?:\.\d+)?)\s*(?:ml|مل)\b/);
  const lt = s.match(/(\d+(?:\.\d+)?)\s*(?:l|liter|litre|لتر)\b/);
  if (l) ml = Math.round(Number(l[1]));
  else if (lt) ml = Math.round(Number(lt[1]) * 1000);
  const c = s.match(/(\d+)\s*(?:capsules?|caps|pods?|sachets?|sac|sticks?|كبسوله|كبسولات|ظرف|اكياس)/);
  if (c) count = Number(c[1]);
  // "20 Sachets x 25g" is the box; keep the sachet weight out of the comparison.
  if (count && /x\s*\d/.test(s)) grams = null;
  return { grams, ml, count };
}

export function tokens(s: string): string[] {
  return normalize(s)
    .replace(/(\d+(?:\.\d+)?)\s*(kg|g|gm|gr|grams?|ml|l)\b/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .map((t) => (t === "caffe" ? "cafe" : arabicWord(t)))
    .filter((t) => t && !STOP.has(t) && !/^\d+$/.test(t));
}

/** Describing words, never what tells two flavors apart. */
const GENERIC = new Set([
  "whole", "beans", "ground", "single", "origin", "selection", "arabica", "roast", "style", "blend", "extra", "bold",
  "classic", "premium", "healthy", "natural", "luxury", "instant", "drink", "cream", "spread", "sauce", "capsules",
]);

/** "Bundle of 2", "2 X …", "Pack of 4": a competitor multipack is not the single item. */
export function packCount(title: string): number {
  const s = normalize(title);
  const m =
    s.match(/^\s*(\d{1,2})\s*(?:[x*×]\s*|jars?\s|packs?\s|pcs?\s|pieces?\s|عبوات?\s|عبوتين)/) ??
    s.match(/(?:bundle|pack|set|box)\s+of\s+(\d{1,2})\b(?!\s*(?:capsules?|caps|pods?|sachets?|sticks?|bars?))/) ??
    // "2*250g", "4 x 250g": several of the same pack (but not "20 sachets x 25g")
    s.match(/(?:^|[^\d.])(\d{1,2})\s*[x*×]\s*\d/);
  if (m) return Number(m[1]);
  if (/عبوتين/.test(s) || /\bduo\b/.test(s)) return 2;
  if (/\btrio\b/.test(s)) return 3;
  return 1;
}

const formsOf = (toks: string[]) => new Set(toks.map((t) => FORMS[t]).filter(Boolean));
const flagsOf = (s: string) => new Set(FLAGS.filter((f) => normalize(s).includes(f)));

type Prepared = {
  item: CompetitorItem;
  toks: Set<string>;
  /** Title and vendor with no spaces or dots, so the brand "goat" is found in "G.O.A.T". */
  squashed: string;
  m: Measures;
  forms: Set<string>;
  flags: Set<string>;
  pack: number;
};

export type CompetitorIndex = { items: Prepared[]; idf: Map<string, number>; byToken: Map<string, Prepared[]>; byCode: Map<string, Prepared[]> };

/** A barcode-like code (8+ digits): the same code means the same product, whatever the title says. */
export function barcodeOf(code: string | null | undefined): string | null {
  const c = String(code ?? "").trim();
  return /^\d{8,14}$/.test(c) ? c.replace(/^0+/, "") : null;
}

export function indexCompetitor(items: CompetitorItem[]): CompetitorIndex {
  const prepared = items.map((item) => {
    const list = tokens(`${item.title} ${item.vendor}`);
    const squashed = normalize(`${item.title} ${item.vendor}`).replace(/[^\p{L}\p{N}]+/gu, "");
    return { item, toks: new Set(list), squashed, m: measures(item.title), forms: formsOf(list), flags: flagsOf(item.title), pack: packCount(item.title) };
  });
  const df = new Map<string, number>();
  const byToken = new Map<string, Prepared[]>();
  for (const p of prepared) {
    for (const t of p.toks) {
      df.set(t, (df.get(t) ?? 0) + 1);
      const list = byToken.get(t);
      if (list) list.push(p);
      else byToken.set(t, [p]);
    }
  }
  const byCode = new Map<string, Prepared[]>();
  for (const p of prepared) {
    const code = barcodeOf(p.item.sku);
    if (!code) continue;
    const list = byCode.get(code);
    if (list) list.push(p);
    else byCode.set(code, [p]);
  }
  const n = Math.max(prepared.length, 1);
  const idf = new Map([...df].map(([t, d]) => [t, Math.log(1 + n / d)]));
  return { items: prepared, idf, byToken, byCode };
}

export type OurProduct = {
  title: string;
  vendor: string;
  brandWords?: BrandWords;
  /** Our barcode and SKU. */
  codes?: (string | null)[];
};

/**
 * How our own catalog tells one brand's products apart.
 * - varying: words some but not all of the brand's products use ("fine", "rich", "intenso"…). A listing
 *   carrying one we don't have is a different flavor, however similar the rest is.
 * - rare: varying words only a few of them use ("dolce", "mountain", "cortado"). Ours has one, so must the listing.
 */
export type BrandWords = { varying: Set<string>; rare: Set<string> };

export function brandWordsByVendor(products: OurProduct[]): Map<string, BrandWords> {
  const groups = new Map<string, Set<string>[]>();
  for (const p of products) {
    const key = normalize(p.vendor).trim();
    const list = groups.get(key) ?? [];
    list.push(new Set(tokens(p.title)));
    groups.set(key, list);
  }
  const out = new Map<string, BrandWords>();
  for (const [key, list] of groups) {
    const count = new Map<string, number>();
    for (const toks of list) for (const t of toks) count.set(t, (count.get(t) ?? 0) + 1);
    const varying = [...count].filter(([t, n]) => n < list.length && t.length > 2);
    // Too few products of a brand to tell a flavor word from a description word.
    const rareLimit = list.length >= 4 ? 2 : 0;
    out.set(key, { varying: new Set(varying.map(([t]) => t)), rare: new Set(varying.filter(([, n]) => n <= rareLimit).map(([t]) => t)) });
  }
  return out;
}

export const vendorKey = (vendor: string) => normalize(vendor).trim();

const sizesAgree = (a: number | null, b: number | null) => a == null || b == null || Math.abs(a - b) <= Math.max(a, b) * 0.02;

/** Similarity 0..1 between one of our products and a competitor item; 0 when they cannot be the same thing. */
type Ours = {
  toks: string[];
  set: Set<string>;
  /** Our rare flavor words ("dolce", "mountain") the listing must also have. */
  mustHave: string[];
  m: Measures;
  forms: Set<string>;
  flags: Set<string>;
  brand: string[];
  pack: number;
  words: BrandWords;
};

/** "classic" and "classico" count as the same word. */
const hasWord = (set: Set<string>, word: string) => {
  if (set.has(word)) return true;
  if (word.length < 4) return false;
  for (const t of set) if (t.length >= 4 && (t.startsWith(word) || word.startsWith(t))) return true;
  return false;
};

/**
 * Rules a listing must pass to be our product at all: same pack, size, form (capsules vs ground) and flags (decaf…).
 * With `byName`, also the brand and flavor-word rules, which a shared barcode makes unnecessary.
 */
function compatible(ours: Ours, c: Prepared, byName: boolean) {
  if (c.pack !== ours.pack) return false;
  if (!sizesAgree(ours.m.grams, c.m.grams) || !sizesAgree(ours.m.ml, c.m.ml) || !sizesAgree(ours.m.count, c.m.count)) return false;
  const both = (k: keyof Measures) => ours.m[k] != null && c.m[k] != null;
  const sized = (m: Measures) => m.grams != null || m.ml != null || m.count != null;
  // Both sides state a size, but different kinds (250g vs 10 capsules): not the same product.
  if (sized(ours.m) && sized(c.m) && !both("grams") && !both("ml") && !both("count")) return false;
  for (const f of ours.forms) if (c.forms.size && !c.forms.has(f)) return false;
  for (const f of c.forms) if (ours.forms.size && !ours.forms.has(f)) return false;
  for (const f of ours.flags) if (!c.flags.has(f)) return false;
  for (const f of c.flags) if (!ours.flags.has(f)) return false;
  if (!byName) return true;
  if (ours.brand.length && !ours.brand.some((b) => c.toks.has(b) || (b.length >= 4 && c.squashed.includes(b)))) return false;
  for (const t of c.toks) if (ours.words.varying.has(t) && !hasWord(ours.set, t)) return false;
  for (const t of ours.mustHave) if (!hasWord(c.toks, t)) return false;
  return true;
}

function score(ours: Ours, c: Prepared, idf: Map<string, number>) {
  if (!compatible(ours, c, true)) return 0;
  if (!sizesAgree(ours.m.grams, c.m.grams) || !sizesAgree(ours.m.ml, c.m.ml) || !sizesAgree(ours.m.count, c.m.count)) return 0;
  // Both sides state a size, but different kinds (250g vs 10 capsules): not the same product.
  // A weight on one side and only a count on the other: a jar vs a box of sachets.
  // A listing with no size at all might still be ours, but trust it less.
  const oursHasSize = ours.m.grams ?? ours.m.ml ?? ours.m.count;
  const theirsHasSize = c.m.grams ?? c.m.ml ?? c.m.count;
  const sizePenalty = oursHasSize != null && theirsHasSize == null ? 0.85 : 1;

  const w = (t: string) => idf.get(t) ?? Math.log(1 + idf.size);
  let shared = 0;
  let oursTotal = 0;
  for (const t of ours.toks) {
    oursTotal += w(t);
    // "goat" is in "G.O.A.T" even though their title splits it into letters.
    if (c.toks.has(t) || (t.length >= 4 && c.squashed.includes(t))) shared += w(t);
  }
  let theirsTotal = 0;
  for (const t of c.toks) theirsTotal += w(t);
  if (!oursTotal || !theirsTotal || !shared) return 0;
  const recall = shared / oursTotal;
  const precision = shared / theirsTotal;
  return ((2 * recall * precision) / (recall + precision)) * sizePenalty;
}

export const MATCH_THRESHOLD = 0.62;

/** Best competitor item for one of our products, or null when nothing is close enough. */
export function bestMatch(
  product: OurProduct,
  index: CompetitorIndex,
  opts: { threshold?: number; scanAll?: boolean } = {},
): { item: CompetitorItem; score: number; by: "barcode" | "name" } | null {
  const vendorToks = tokens(product.vendor).filter((t) => t.length > 1);
  // An Arabic title also carries the brand's English name, which is what other shops write.
  const toks = [...new Set([...tokens(product.title), ...(hasArabic(product.title) ? vendorToks : [])])];
  const ours: Ours = {
    toks,
    set: new Set(toks),
    pack: packCount(product.title),
    words: product.brandWords ?? { varying: new Set(), rare: new Set() },
    mustHave: [],
    m: measures(product.title),
    forms: formsOf(toks),
    flags: flagsOf(product.title),
    // The brand must appear: the vendor name, or failing that our title's first word (Arabic titles use the Arabic brand).
    brand: [...vendorToks.slice(0, 1), ...toks.slice(0, 1)],
  };
  // A rare flavor word of ours only rules a listing out when this competitor uses that word somewhere:
  // then they sell that flavor separately and a listing without it is a different one.
  const described = new Set(tokens(product.title.match(/[([][^)\]]*[)\]]/g)?.join(" ") ?? ""));
  ours.mustHave = toks.filter((t) => ours.words.rare.has(t) && !GENERIC.has(t) && !described.has(t) && index.byToken.has(t));
  // Same barcode: the strongest sign, but shops copy codes between flavors, so it must still be the same
  // size, form and flavor (any score above zero passes those rules).
  for (const code of product.codes ?? []) {
    const hits = (index.byCode.get(barcodeOf(code) ?? "") ?? []).filter((p) => compatible(ours, p, false));
    if (hits.length) {
      const pick = hits.find((p) => p.item.available) ?? hits[0];
      return { item: pick.item, score: 1, by: "barcode" };
    }
  }

  const candidates = new Set<Prepared>();
  for (const t of ours.brand) for (const p of index.byToken.get(t) ?? []) candidates.add(p);
  const longBrands = ours.brand.filter((b) => b.length >= 4);
  if (longBrands.length && opts.scanAll !== false) for (const p of index.items) if (longBrands.some((b) => p.squashed.includes(b))) candidates.add(p);

  let best: { item: CompetitorItem; score: number; by: "barcode" | "name" } | null = null;
  for (const c of candidates) {
    const s = score(ours, c, index.idf);
    // Prefer an in-stock listing when two are equally close.
    const adjusted = s + (c.item.available ? 0.001 : 0);
    if (s >= (opts.threshold ?? MATCH_THRESHOLD) && (!best || adjusted > best.score)) best = { item: c.item, score: adjusted, by: "name" };
  }
  return best;
}

/** Search a competitor's items by free text (for picking a match by hand). */
export function searchItems(query: string, index: CompetitorIndex, limit = 12): CompetitorItem[] {
  const words = tokens(query);
  const nums = normalize(query).match(/\d+/g) ?? [];
  if (!words.length && !nums.length) return [];
  return index.items
    .map((p) => {
      const t = normalize(p.item.title);
      let s = 0;
      for (const w of words) if (p.toks.has(w)) s += index.idf.get(w) ?? 1;
      else if (t.includes(w)) s += 0.5;
      for (const n of nums) if (t.includes(n)) s += 0.3;
      return { p, s };
    })
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((r) => r.p.item);
}
