import { handle } from "@/lib/api";
import { readPriceFromPage, setLink, type Link } from "@/lib/market";

/**
 * How one product is priced at one competitor:
 * - pin: use this listing from their synced catalog
 * - none: they don't sell it
 * - manual: a typed price and/or a product link (the price is read from the link when left empty)
 * - auto: forget the choice and match by title again
 */
export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as {
    variantId: string;
    competitorId: string;
    link: { type: "pin"; key: string } | { type: "none" } | { type: "auto" } | { type: "manual"; price?: number | null; url?: string | null };
  };
  if (!body.variantId || !body.competitorId) throw new Error("Missing product or competitor");
  const l = body.link;
  let link: Link | null;
  let warning: string | null = null;
  if (l.type === "auto") link = null;
  else if (l.type === "none") link = { type: "none" };
  else if (l.type === "pin") {
    if (!l.key) throw new Error("Missing listing");
    link = { type: "pin", key: l.key };
  } else if (l.type === "manual") {
    const url = l.url?.trim() || null;
    if (url && !/^https?:\/\//i.test(url)) throw new Error("The link must start with http:// or https://");
    let price = l.price != null && Number(l.price) > 0 ? Number(l.price) : null;
    let error: string | null = null;
    if (price == null && url) {
      try {
        price = await readPriceFromPage(url);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        warning = `Saved the link, but couldn't read the price: ${error}. Type the price in.`;
      }
    }
    if (price == null && !url) throw new Error("Enter a price or a link");
    link = { type: "manual", price, url, updatedAt: new Date().toISOString(), error };
  } else {
    throw new Error("Unknown link type");
  }
  await setLink(body.variantId, body.competitorId, link);
  return { ok: true, warning };
});
