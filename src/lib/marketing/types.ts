// Shapes shared by the Marketing server code and pages (no server imports here).

export type Language = "en" | "ar";

export type QuickLink = { id: string; title: string; url: string; platform: string; addedAt: string };

export type MetaStatus = {
  connected: boolean;
  pageName: string | null;
  pageId: string | null;
  igUsername: string | null;
  igUserId: string | null;
  adAccountId: string | null;
  adAccountName: string | null;
  connectedAt: string | null;
  error: string | null;
};

export type ActiveAd = {
  id: string;
  name: string;
  status: string;
  campaign: string | null;
  adset: string | null;
  thumbnail: string | null;
  text: string | null;
  spend: number | null;
  impressions: number | null;
  clicks: number | null;
  ctr: number | null;
  previewUrl: string | null;
  managerUrl: string;
};

export type BlogProduct = { ref: string; title: string; vendor: string; url: string; image: string | null; price: number | null };

export type BlogDraft = {
  id: string;
  language: Language;
  /** awaiting = prompt made, waiting for the answer from ChatGPT/Claude to be pasted back. */
  status: "awaiting" | "ready" | "published" | "discarded";
  createdAt: string;
  /** Stable id of the topic (e.g. "brand:davidoff"), so the same topic isn't suggested twice. */
  topicKey: string;
  /** The prompt to paste into ChatGPT or Claude. */
  prompt: string;
  topic: string;
  angle: string;
  primaryKeyword: string;
  keywords: string[];
  searchedPhrases: string[];
  title: string;
  slug: string;
  metaTitle: string;
  metaDescription: string;
  excerpt: string;
  /** Article body without the products and FAQ blocks (those are rendered from `products` / `faq`). */
  bodyHtml: string;
  faq: { q: string; a: string }[];
  products: BlogProduct[];
  tags: string[];
  imagePrompt: string;
  imageAlt: string;
  image: string | null;
  publishedUrl: string | null;
  publishedAt: string | null;
};

export type SocialKind = "post" | "story";

export type SocialOption = {
  id: string;
  caption: string;
  hashtags: string[];
  imagePrompt: string;
  /** Catalog products shown in the image; their photos are given to the image model as references. */
  productRefs: string[];
  image: string | null;
};

export type SocialDraft = {
  id: string;
  kind: SocialKind;
  language: Language;
  brief: string | null;
  createdAt: string;
  /** The prompt to paste into ChatGPT or Claude. */
  prompt: string;
  options: SocialOption[];
  status: "awaiting" | "draft" | "posted" | "discarded";
  posted: { platform: "facebook" | "instagram"; id: string; url: string | null }[];
  postErrors: string[];
};
