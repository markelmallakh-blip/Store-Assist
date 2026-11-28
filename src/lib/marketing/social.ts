import { randomUUID } from "node:crypto";
import { z } from "zod";
import { readJson, writeJson } from "@/lib/app-store";
import { publicUrl, saveImage } from "./media";
import { publish, recentPosts } from "./meta";
import { jpegFromDataUrl, parsePasted } from "./paste";
import { catalogLines, storeProducts } from "./store";
import type { Language, SocialDraft, SocialKind } from "./types";

/**
 * Instagram / Facebook posts and stories, written with the team's own ChatGPT or Claude (no paid API).
 * The dashboard builds the prompt (products, our latest captions for the tone, the brief), the reply
 * with 3 options is pasted back, the images made in ChatGPT are uploaded, and the chosen one is posted.
 */

const DRAFTS = "marketing/social-drafts.json";

async function all() {
  return readJson<SocialDraft[]>(DRAFTS, []);
}
async function save(list: SocialDraft[]) {
  await writeJson(DRAFTS, list.slice(0, 100));
}
async function update(id: string, fn: (d: SocialDraft) => SocialDraft) {
  const list = await all();
  const i = list.findIndex((d) => d.id === id);
  if (i < 0) throw new Error("This draft no longer exists.");
  list[i] = fn(list[i]);
  await save(list);
  return list[i];
}
export async function listSocial() {
  return all();
}

const KIND_RULES: Record<SocialKind, string> = {
  post: "a feed post for Instagram and Facebook: square image (1:1); caption of 1–4 short paragraphs with a clear call to action (order on cupcairo.com).",
  story: "a story for Instagram and Facebook: vertical image (9:16) with important content in the middle, calm top and bottom; very little text on the image (a short headline and a CTA like “Shop now” or a price).",
};

const AnswerSchema = z.object({
  options: z
    .array(
      z.object({
        caption: z.string().default(""),
        hashtags: z.array(z.string()).default([]),
        imagePrompt: z.string().default(""),
        productRefs: z.array(z.string()).default([]),
      }),
    )
    .min(1),
});

/** Build the prompt for ChatGPT/Claude from the brief (or ask for ideas when there's no brief). */
export async function prepareSocial(input: { kind: SocialKind; language: Language; brief: string | null }) {
  const [{ products }, posts] = await Promise.all([storeProducts(), recentPosts().catch(() => [])]);
  const captions = posts
    .map((p) => p.caption.trim())
    .filter(Boolean)
    .slice(0, 8);
  const prompt = `You create social media content for Cupcairo (cupcairo.com), an online coffee and grocery shop in Egypt.

Make 3 clearly different options for ${KIND_RULES[input.kind]}
Write captions in ${input.language === "ar" ? "Arabic (Egyptian-friendly)" : "English"}.

${input.brief ? `BRIEF FROM OUR TEAM\n${input.brief}` : "NO BRIEF: suggest what we should post now (a product spotlight, an offer idea, coffee tips, a seasonal moment in Egypt…). Make the 3 options 3 different ideas."}

OUR LOOK AND FEEL
${captions.length ? `Match the tone, length, emoji and hashtag habits of our latest captions:\n${captions.map((c) => `---\n${c.slice(0, 500)}`).join("\n")}\n---` : "Clean, bright product photography on warm neutral backgrounds; friendly, short captions."}
If I attached screenshots of our feed, match their colours, backgrounds, photo style and text-on-image style exactly.

OUR PRODUCTS (ref | name | brand | type | price) — feature real ones, in stock first:
${catalogLines(products)}

ANSWER FORMAT
Reply with ONLY one JSON code block in exactly this shape:
\`\`\`json
{
  "options": [
    {
      "caption": "ready-to-post caption without hashtags${input.kind === "story" ? " (one short line or empty for stories)" : ""}",
      "hashtags": ["5–10 hashtags without #"],
      "imagePrompt": "a detailed prompt for the image; any text on the image short and spelled exactly; say which products appear",
      "productRefs": ["P12"]
    }
  ]
}
\`\`\`
Then create the image for each option (${input.kind === "story" ? "vertical 9:16" : "square 1:1"}), showing our real product packaging accurately.`;

  const draft: SocialDraft = {
    id: randomUUID(),
    kind: input.kind,
    language: input.language,
    brief: input.brief,
    createdAt: new Date().toISOString(),
    prompt,
    options: [],
    status: "awaiting",
    posted: [],
    postErrors: [],
  };
  await save([draft, ...(await all())]);
  return draft;
}

/** The reply from ChatGPT/Claude, pasted back. Pasting again replaces the options (e.g. after asking for changes). */
export async function applySocialAnswer(id: string, pasted: string) {
  const a = parsePasted(pasted, AnswerSchema);
  return update(id, (d) => ({
    ...d,
    status: d.status === "posted" ? "posted" : "draft",
    options: a.options.slice(0, 5).map((o, i) => ({
      id: randomUUID(),
      caption: o.caption,
      hashtags: o.hashtags.map((h) => h.replace(/^#/, "")),
      imagePrompt: o.imagePrompt,
      productRefs: o.productRefs,
      // Keep an image already uploaded for the same position.
      image: d.options[i]?.image ?? null,
    })),
  }));
}

export async function setOptionImage(draftId: string, optionId: string, dataUrl: string) {
  const image = await saveImage(jpegFromDataUrl(dataUrl));
  return update(draftId, (d) => {
    if (!d.options.some((o) => o.id === optionId)) throw new Error("This option no longer exists.");
    return { ...d, options: d.options.map((o) => (o.id === optionId ? { ...o, image } : o)) };
  });
}

/** Photos of the products an option features, so the team can attach them in ChatGPT for accurate packaging. */
export async function productPhotos(refs: string[]) {
  const { products } = await storeProducts();
  return refs.map((r) => products.find((p) => p.ref === r)).filter((p) => p !== undefined).map((p) => ({ ref: p.ref, title: p.title, image: p.image, url: p.url }));
}

export async function postOption(input: { draftId: string; optionId: string; platforms: ("facebook" | "instagram")[]; caption: string; origin: string }) {
  const draft = (await all()).find((d) => d.id === input.draftId);
  const option = draft?.options.find((o) => o.id === input.optionId);
  if (!draft || !option) throw new Error("This option no longer exists.");
  if (!option.image) throw new Error("Upload the image for this option first.");
  if (!input.platforms.length) throw new Error("Choose Facebook, Instagram or both.");
  const { results, errors } = await publish({ kind: draft.kind, imageUrl: publicUrl(option.image, input.origin), caption: input.caption, platforms: input.platforms });
  const updated = await update(input.draftId, (d) => ({
    ...d,
    status: results.length ? "posted" : d.status,
    posted: [...d.posted, ...results],
    postErrors: errors,
    options: d.options.map((o) => (o.id === input.optionId ? { ...o, caption: input.caption } : o)),
  }));
  return { draft: updated, results, errors };
}

export async function discardSocial(id: string) {
  return update(id, (d) => ({ ...d, status: "discarded" }));
}
