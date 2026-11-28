import { assertNoUserErrors, gql, ShopifyError } from "@/lib/shopify/client";

/** What Marketing needs from the Shopify store: products with their web addresses, and the blog. */

export type StoreProduct = {
  ref: string;
  id: string;
  title: string;
  vendor: string;
  type: string;
  tags: string[];
  url: string;
  image: string | null;
  price: number | null;
  available: boolean;
};

let cache: { at: number; shopUrl: string; products: StoreProduct[] } | null = null;

const PRODUCTS = /* GraphQL */ `
  query MarketingProducts($cursor: String) {
    shop { primaryDomain { url } }
    products(first: 250, after: $cursor, query: "status:active") {
      nodes {
        id
        title
        handle
        vendor
        productType
        tags
        totalInventory
        tracksInventory
        onlineStoreUrl
        featuredMedia { preview { image { url(transform: { maxWidth: 800 }) } } }
        priceRangeV2 { minVariantPrice { amount } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

type RawProduct = {
  id: string;
  title: string;
  handle: string;
  vendor: string;
  productType: string;
  tags: string[];
  totalInventory: number | null;
  tracksInventory: boolean;
  onlineStoreUrl: string | null;
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  priceRangeV2: { minVariantPrice: { amount: string } };
};

/** Active products on the online store (cached 10 minutes). Refs P1, P2… are stable for one listing. */
export async function storeProducts(): Promise<{ shopUrl: string; products: StoreProduct[] }> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache;
  const raw: RawProduct[] = [];
  let shopUrl = "";
  let cursor: string | null = null;
  for (let i = 0; i < 20; i++) {
    const data: {
      shop: { primaryDomain: { url: string } };
      products: { nodes: RawProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
    } = await gql(PRODUCTS, { cursor });
    shopUrl = data.shop.primaryDomain.url.replace(/\/$/, "");
    raw.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  const products = raw
    .sort((a, b) => a.id.localeCompare(b.id))
    .map<StoreProduct>((p, i) => ({
      ref: `P${i + 1}`,
      id: p.id,
      title: p.title,
      vendor: p.vendor,
      type: p.productType,
      tags: p.tags,
      url: p.onlineStoreUrl || `${shopUrl}/products/${p.handle}`,
      image: p.featuredMedia?.preview?.image?.url ?? null,
      price: Number(p.priceRangeV2.minVariantPrice.amount) || null,
      available: !p.tracksInventory || (p.totalInventory ?? 0) > 0,
    }));
  cache = { at: Date.now(), shopUrl, products };
  return cache;
}

/** Compact catalog for prompts: one line per product. */
export function catalogLines(products: StoreProduct[]) {
  return products
    .map((p) => `${p.ref} | ${p.title} | ${p.vendor || "-"} | ${p.type || "-"} | ${p.price ?? "-"} EGP${p.available ? "" : " | out of stock"}`)
    .join("\n");
}

// ── Blog ──

const CONTENT_SCOPE_HELP =
  "The Shopify app can't use the blog yet. In dev.shopify.com → your app → Versions → Create version, add the scopes read_content and write_content, release it, then open the app on your store and approve the update.";

function contentError(e: unknown): never {
  if (e instanceof ShopifyError && /access denied|read_content|write_content|scope/i.test(e.message)) throw new Error(CONTENT_SCOPE_HELP);
  throw e;
}

export type Blog = { id: string; title: string; handle: string };

export async function listBlogs(): Promise<Blog[]> {
  try {
    const data = await gql<{ blogs: { nodes: Blog[] } }>(`query MarketingBlogs { blogs(first: 20) { nodes { id title handle } } }`);
    return data.blogs.nodes;
  } catch (e) {
    contentError(e);
  }
}

/** Titles already on the store's blogs, so new posts never repeat them. */
export async function existingArticleTitles(): Promise<string[]> {
  try {
    const data = await gql<{ articles: { nodes: { title: string; tags: string[] }[] } }>(
      `query MarketingArticles { articles(first: 250, sortKey: PUBLISHED_AT, reverse: true) { nodes { title tags } } }`,
    );
    return data.articles.nodes.map((a) => a.title);
  } catch (e) {
    contentError(e);
  }
}

export async function createArticle(input: {
  blogId: string;
  title: string;
  handle: string;
  body: string;
  summary: string;
  tags: string[];
  imageUrl: string | null;
  imageAlt: string;
  metaTitle: string;
  metaDescription: string;
}) {
  try {
    const data = await gql<{
      articleCreate: { article: { id: string; handle: string; blog: { handle: string } } | null; userErrors: { message: string; field?: string[] | null }[] };
    }>(
      `mutation MarketingArticleCreate($article: ArticleCreateInput!) {
        articleCreate(article: $article) {
          article { id handle blog { handle } }
          userErrors { field message }
        }
      }`,
      {
        article: {
          blogId: input.blogId,
          title: input.title,
          handle: input.handle,
          body: input.body,
          summary: input.summary,
          tags: input.tags,
          isPublished: true,
          author: { name: "Cupcairo" },
          image: input.imageUrl ? { url: input.imageUrl, altText: input.imageAlt } : undefined,
          metafields: [
            { namespace: "global", key: "title_tag", type: "single_line_text_field", value: input.metaTitle },
            { namespace: "global", key: "description_tag", type: "multi_line_text_field", value: input.metaDescription },
          ],
        },
      },
    );
    assertNoUserErrors("Publishing the blog post", data.articleCreate.userErrors);
    return data.articleCreate.article!;
  } catch (e) {
    contentError(e);
  }
}
