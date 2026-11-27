import { handle } from "@/lib/api";
import { loadMarket, saveBrowserRead, syncMarket } from "@/lib/market";
import type { CompetitorItem } from "@/lib/market-match";

export const maxDuration = 300;

/**
 * The Sync button, in two kinds of call:
 * - { competitorId, items }: one Shopify competitor's catalog, read by the browser (one call each keeps uploads small)
 * - { finish: true, readByBrowser, browserErrors }: read whatever the browser couldn't, refresh Amazon/noon links,
 *   and return the refreshed page
 */
export const POST = handle(async (request: Request) => {
  const body = (await request.json().catch(() => ({}))) as
    | { competitorId: string; items: CompetitorItem[]; batch?: string; part?: number }
    | { finish: true; readByBrowser?: string[]; browserErrors?: Record<string, string> };
  if ("competitorId" in body) {
    const part = body.batch ? { batch: body.batch, index: Number(body.part) || 0 } : undefined;
    return { saved: await saveBrowserRead(body.competitorId, body.items, part) };
  }
  const result = await syncMarket({ readByBrowser: body.readByBrowser, browserErrors: body.browserErrors });
  return { result, market: await loadMarket() };
});
