import { randomUUID } from "node:crypto";
import { z } from "zod";
import { readJson, writeJson } from "@/lib/app-store";
import { searchPhrases } from "./keywords";
import { publicUrl, saveImage } from "./media";
import { jpegFromDataUrl, parsePasted } from "./paste";
import { articleHtml } from "./render";
import { createArticle, existingArticleTitles, listBlogs, storeProducts, type StoreProduct } from "./store";
import type { BlogDraft, Language } from "./types";

/**
 * SEO/AEO blog posts for the Cupcairo store, written with the team's own ChatGPT or Claude (no paid API):
 * 1. prepare: pick a topic nobody covered yet from what we sell, collect real Google searches and the
 *    matching products, and build one prompt to paste into ChatGPT/Claude
 * 2. answer: the reply is pasted back, checked and turned into a preview
 * 3. image: the hero image made in ChatGPT is uploaded
 * Then the person publishes, regenerates (next topic) or discards it.
 */

const KEY = "marketing/blog-drafts.json";

async function all() {
  return readJson<BlogDraft[]>(KEY, []);
}
async function save(list: BlogDraft[]) {
  await writeJson(KEY, list.slice(0, 200));
}
async function update(id: string, patch: Partial<BlogDraft>) {
  const list = await all();
  const i = list.findIndex((d) => d.id === id);
  if (i < 0) throw new Error("This draft no longer exists.");
  list[i] = { ...list[i], ...patch };
  await save(list);
  return list[i];
}

export async function listDrafts() {
  return all();
}
export async function getDraft(id: string) {
  const d = (await all()).find((x) => x.id === id);
  if (!d) throw new Error("This draft no longer exists.");
  return d;
}

// ── Topics ──

type Topic = { key: string; label: string; keyword: string; products: StoreProduct[] };

/** Coffee themes that work for any catalog; a theme is used only when we sell at least 2 matching products. */
const THEMES: { key: string; label: string; keyword: string; match: RegExp }[] = [
  { key: "arabica", label: "Arabica coffee", keyword: "arabica coffee", match: /arabica/i },
  { key: "robusta", label: "Arabica vs Robusta: which coffee is stronger?", keyword: "robusta coffee", match: /robusta/i },
  { key: "capsules-nespresso", label: "Nespresso-compatible capsules guide", keyword: "nespresso compatible capsules", match: /nespresso/i },
  { key: "capsules-dolce", label: "Dolce Gusto capsules guide", keyword: "dolce gusto capsules", match: /dolce\s*gusto/i },
  { key: "capsules", label: "How to choose coffee capsules", keyword: "coffee capsules", match: /capsul|pods?\b/i },
  { key: "instant", label: "Best instant coffee", keyword: "instant coffee", match: /instant|soluble|نسكافيه|سريعة/i },
  { key: "ground", label: "Ground coffee for moka pot, French press and filter", keyword: "ground coffee", match: /ground|مطحون/i },
  { key: "beans", label: "Whole coffee beans: why grind fresh", keyword: "coffee beans", match: /\bbeans?\b|whole bean|حبوب/i },
  { key: "espresso", label: "Espresso at home", keyword: "espresso coffee", match: /espresso|ristretto/i },
  { key: "turkish", label: "Turkish coffee guide", keyword: "turkish coffee", match: /turkish|mehmet|efendi|abu auf|أبو عوف|تركي/i },
  { key: "decaf", label: "Decaf coffee: taste without the caffeine", keyword: "decaf coffee", match: /decaf/i },
  { key: "cappuccino", label: "Cappuccino and latte at home", keyword: "cappuccino at home", match: /cappuccino|latte|macchiato|flat white/i },
  { key: "gold", label: "Premium gold coffee", keyword: "gold coffee", match: /\bgold\b/i },
  { key: "spreads", label: "Chocolate and caramel spreads", keyword: "chocolate spread", match: /spread|nutella|lotus|mordjene|morgan/i },
  { key: "sauces-syrups", label: "Coffee syrups and sauces for café drinks", keyword: "coffee syrup", match: /syrup|sauce/i },
];

const inStockFirst = (a: StoreProduct, b: StoreProduct) => Number(b.available) - Number(a.available);
const text = (p: StoreProduct) => `${p.title} ${p.vendor} ${p.type} ${p.tags.join(" ")}`;

function topics(products: StoreProduct[]): Topic[] {
  const out: Topic[] = [];
  // One topic per brand with at least 2 products.
  const byVendor = new Map<string, StoreProduct[]>();
  for (const p of products) if (p.vendor) byVendor.set(p.vendor, [...(byVendor.get(p.vendor) ?? []), p]);
  for (const [vendor, list] of byVendor) {
    if (list.length >= 2) out.push({ key: `brand:${vendor.toLowerCase()}`, label: `${vendor}: the complete guide`, keyword: `${vendor} coffee`, products: list });
  }
  for (const t of THEMES) {
    const list = products.filter((p) => t.match.test(text(p)));
    if (list.length >= 2) out.push({ key: `theme:${t.key}`, label: t.label, keyword: t.keyword, products: list });
  }
  return out.map((t) => ({ ...t, products: [...t.products].sort(inStockFirst).slice(0, 8) }));
}

async function nextTopic(products: StoreProduct[], skip?: string) {
  const [drafts, titles] = await Promise.all([all(), existingArticleTitles().catch(() => [] as string[])]);
  const usedKeys = new Set(drafts.map((d) => d.topicKey));
  if (skip) usedKeys.add(skip);
  const titleText = titles.join(" | ").toLowerCase();
  const candidates = topics(products).filter((t) => !usedKeys.has(t.key) && !titleText.includes(t.keyword.toLowerCase()));
  if (!candidates.length) throw new Error("Every topic from your catalog has been covered. Add products or brands to get new topics.");
  // Prefer topics with more products to link; a little randomness keeps the order varied.
  candidates.sort((a, b) => b.products.length - a.products.length);
  const pick = candidates[Math.floor(Math.random() * Math.min(5, candidates.length))];
  return { topic: pick, covered: [...titles, ...drafts.filter((d) => d.title).map((d) => d.title)] };
}

// ── Prompt ──

const AnswerSchema = z.object({
  title: z.string().min(5),
  slug: z.string().min(3),
  metaTitle: z.string().min(5),
  metaDescription: z.string().min(20),
  excerpt: z.string().min(10),
  primaryKeyword: z.string().min(2),
  keywords: z.array(z.string()).default([]),
  bodyHtml: z.string().min(200),
  faq: z.array(z.object({ q: z.string(), a: z.string() })).min(1),
  productRefs: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  imagePrompt: z.string().default(""),
  imageAlt: z.string().default(""),
});

function buildPrompt(input: { language: Language; topic: Topic; phrases: string[]; covered: string[] }) {
  const { language, topic } = input;
  const lang = language === "ar" ? "Arabic (Modern Standard, friendly for Egyptian readers)" : "English";
  return `You are the SEO and AEO (answer-engine optimisation) writer for Cupcairo (cupcairo.com), an online coffee and grocery shop in Egypt.

Write ONE blog post in ${lang} about: "${topic.label}".
Main search phrase to rank for: "${topic.keyword}" (translate naturally if writing in Arabic).

GOALS
- Rank on Google (SEO) and be quoted by AI answer engines like ChatGPT, Gemini and Google AI Overviews (AEO).
- 900–1300 words. Start with a 2–3 sentence direct answer to the main question.
- Use the main phrase in the title, the first paragraph, one H2 and naturally 3–5 times overall. Use the real searches below.
- Phrase many H2/H3 headings as the questions people search ("What is…?", "How do I…?", "Which … is best for…?") and answer each in the first sentence under it.
- Include at least one list and, if useful, a simple comparison table.
- Mention the products below by name where they fit, linking each with <a href="PRODUCT URL">.
- Accurate and practical: no made-up facts, prices or health claims. Egyptian context (EGP, delivery in Egypt) where relevant. Friendly expert tone, not salesy.
- Must not repeat these posts we already have: ${input.covered.length ? input.covered.slice(0, 40).map((t) => `"${t}"`).join(", ") : "(none yet)"}.

REAL GOOGLE SEARCHES IN EGYPT AROUND THIS TOPIC
${input.phrases.length ? input.phrases.map((p) => `- ${p}`).join("\n") : "- (none found; use common questions)"}

OUR PRODUCTS FOR THIS POST (ref | name | price | URL)
${topic.products.map((p) => `${p.ref} | ${p.title} | ${p.price ?? "-"} EGP | ${p.url}`).join("\n")}

ANSWER FORMAT
Reply with ONLY one JSON code block in exactly this shape (no other text):
\`\`\`json
{
  "title": "H1 title, max 65 characters, includes the main phrase",
  "slug": "url-handle-in-english-lowercase-with-hyphens",
  "metaTitle": "SEO title, max 60 characters",
  "metaDescription": "140–155 characters with the main phrase and a reason to click",
  "excerpt": "2-sentence summary for the blog list",
  "primaryKeyword": "the main phrase",
  "keywords": ["8–12 secondary keywords you used"],
  "bodyHtml": "<p>…</p><h2>…</h2>… using only p, h2, h3, ul, ol, li, strong, em, a, table, tr, th, td. No h1, no images, no FAQ and no product list (we add those).",
  "faq": [{"q": "a real question people search", "a": "a direct 40–70 word answer that makes sense on its own"}],
  "productRefs": ["P1", "P2"],
  "tags": ["3–6 blog tags"],
  "imagePrompt": "a prompt for one landscape hero photo for this post, no text or logos",
  "imageAlt": "alt text for that photo with the main phrase"
}
\`\`\`
Give 6–8 FAQ items. In productRefs list the products to show under the post, best match first.

After the JSON, create the hero image from your imagePrompt: landscape 3:2, bright, appetizing, premium e-commerce photography, natural light, no text, no logos.`;
}

/** Step 1: choose a new topic and build the prompt to paste into ChatGPT or Claude. */
export async function prepareDraft(language: Language, skipTopicKey?: string) {
  const { products } = await storeProducts();
  if (!products.length) throw new Error("No active products found on the store.");
  const { topic, covered } = await nextTopic(products, skipTopicKey);
  const phrases = await searchPhrases([topic.keyword], language);
  const draft: BlogDraft = {
    id: randomUUID(),
    language,
    status: "awaiting",
    createdAt: new Date().toISOString(),
    topicKey: topic.key,
    prompt: buildPrompt({ language, topic, phrases, covered }),
    topic: topic.label,
    angle: "",
    primaryKeyword: topic.keyword,
    keywords: [],
    searchedPhrases: phrases,
    title: "",
    slug: "",
    metaTitle: "",
    metaDescription: "",
    excerpt: "",
    bodyHtml: "",
    faq: [],
    products: topic.products.map((p) => ({ ref: p.ref, title: p.title, vendor: p.vendor, url: p.url, image: p.image, price: p.price })),
    tags: [],
    imagePrompt: "",
    imageAlt: "",
    image: null,
    publishedUrl: null,
    publishedAt: null,
  };
  await save([draft, ...(await all())]);
  return draft;
}

/** Step 2: the reply from ChatGPT/Claude, pasted back. */
export async function applyAnswer(id: string, pasted: string) {
  const d = await getDraft(id);
  const a = parsePasted(pasted, AnswerSchema);
  const byRef = new Map(d.products.map((p) => [p.ref, p]));
  const picked = a.productRefs.map((r) => byRef.get(r.trim().toUpperCase())).filter((p) => p !== undefined);
  return update(id, {
    status: "ready",
    title: a.title,
    slug: a.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || d.topicKey.replace(/[^a-z0-9]+/g, "-"),
    metaTitle: a.metaTitle,
    metaDescription: a.metaDescription,
    excerpt: a.excerpt,
    primaryKeyword: a.primaryKeyword,
    keywords: a.keywords,
    bodyHtml: a.bodyHtml,
    faq: a.faq,
    tags: a.tags,
    imagePrompt: a.imagePrompt,
    imageAlt: a.imageAlt || a.title,
    products: picked.length ? picked : d.products,
  });
}

/** Step 3: the hero image (made in ChatGPT, uploaded as JPEG). */
export async function setDraftImage(id: string, dataUrl: string) {
  await getDraft(id);
  return update(id, { image: await saveImage(jpegFromDataUrl(dataUrl)) });
}

export async function publishDraft(id: string, blogId: string | null, origin: string) {
  const d = await getDraft(id);
  if (d.status !== "ready") throw new Error(d.status === "published" ? "Already published." : "Paste ChatGPT's answer first.");
  const blogs = await listBlogs();
  const blog = blogs.find((b) => b.id === blogId) ?? blogs[0];
  if (!blog) throw new Error("The store has no blog yet. Create one in Shopify admin → Online Store → Blog posts → Manage blogs.");
  const imageUrl = d.image ? publicUrl(d.image, origin) : null;
  const article = await createArticle({
    blogId: blog.id,
    title: d.title,
    handle: d.slug,
    body: articleHtml(d, { imageUrl }),
    summary: `<p>${d.excerpt.replace(/</g, "&lt;")}</p>`,
    tags: d.tags,
    imageUrl,
    imageAlt: d.imageAlt,
    metaTitle: d.metaTitle,
    metaDescription: d.metaDescription,
  });
  const { shopUrl } = await storeProducts();
  return update(id, { status: "published", publishedAt: new Date().toISOString(), publishedUrl: `${shopUrl}/blogs/${article.blog.handle}/${article.handle}` });
}

/** Discard keeps a small record so the same topic isn't suggested again. */
export async function discardDraft(id: string) {
  return update(id, { status: "discarded", bodyHtml: "", faq: [], searchedPhrases: [], prompt: "" });
}
