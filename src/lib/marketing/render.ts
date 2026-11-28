import type { BlogDraft } from "./types";

/** Builds the final article HTML (shared by the preview and by publishing). Safe to import in the browser. */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Keep only plain formatting tags from AI-written HTML. */
export function cleanHtml(html: string) {
  return html
    .replace(/<\s*(script|style|iframe|object|embed|form)[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"')
    .replace(/<h1(\s[^>]*)?>/gi, "<h2>")
    .replace(/<\/h1>/gi, "</h2>");
}

function productsBlock(d: BlogDraft) {
  if (!d.products.length) return "";
  const heading = d.language === "ar" ? "منتجات ذات صلة من كب كايرو" : "Shop the products in this article";
  const cta = d.language === "ar" ? "تسوق الآن" : "Shop now";
  const cards = d.products
    .map(
      (p) => `<a href="${esc(p.url)}" style="flex:1 1 160px;max-width:220px;display:block;text-decoration:none;color:inherit;border:1px solid #e5e5e5;border-radius:12px;padding:12px;text-align:center">
${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:contain;border-radius:8px">` : ""}
<span style="display:block;margin-top:8px;font-size:14px;line-height:1.35">${esc(p.title)}</span>
${p.price ? `<strong style="display:block;margin-top:4px">${p.price.toLocaleString("en")} EGP</strong>` : ""}
<span style="display:inline-block;margin-top:8px;padding:6px 14px;border-radius:999px;background:#111;color:#fff;font-size:13px">${cta}</span>
</a>`,
    )
    .join("\n");
  return `<h2>${heading}</h2>\n<div style="display:flex;flex-wrap:wrap;gap:12px;margin:16px 0">${cards}</div>`;
}

function faqBlock(d: BlogDraft) {
  if (!d.faq.length) return "";
  const heading = d.language === "ar" ? "أسئلة شائعة" : "Frequently asked questions";
  return `<h2>${heading}</h2>\n${d.faq.map((f) => `<h3>${esc(f.q)}</h3>\n<p>${esc(f.a)}</p>`).join("\n")}`;
}

/** schema.org data so search engines and AI answer engines can read the Q&A and products directly. */
function structuredData(d: BlogDraft, imageUrl: string | null) {
  const graph: Record<string, unknown>[] = [
    {
      "@type": "BlogPosting",
      headline: d.title,
      description: d.metaDescription,
      inLanguage: d.language,
      keywords: [d.primaryKeyword, ...d.keywords].join(", "),
      ...(imageUrl ? { image: imageUrl } : {}),
      author: { "@type": "Organization", name: "Cupcairo" },
      publisher: { "@type": "Organization", name: "Cupcairo" },
    },
  ];
  if (d.faq.length) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: d.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  if (d.products.length) {
    graph.push({
      "@type": "ItemList",
      itemListElement: d.products.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: p.url, name: p.title })),
    });
  }
  return `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>`;
}

export function articleHtml(d: BlogDraft, opts: { imageUrl?: string | null; forPreview?: boolean } = {}) {
  const parts = [cleanHtml(d.bodyHtml), productsBlock(d), faqBlock(d)];
  if (!opts.forPreview) parts.push(structuredData(d, opts.imageUrl ?? null));
  const html = parts.filter(Boolean).join("\n");
  return d.language === "ar" ? `<div dir="rtl" lang="ar">${html}</div>` : html;
}
