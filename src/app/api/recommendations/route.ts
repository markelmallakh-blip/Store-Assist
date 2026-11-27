import { handle } from "@/lib/api";
import { getMarketMeta } from "@/lib/market";
import { loadRecommendations } from "@/lib/recommendations";

/** Products the competitors sell that we don't, filtered and paged on the server (there can be thousands). */
export const GET = handle(async (request: Request) => {
  const p = new URL(request.url).searchParams;
  const [result, meta] = await Promise.all([
    loadRecommendations({
      q: p.get("q") ?? "",
      minShops: Number(p.get("minShops")) || 1,
      inStock: p.get("inStock") === "1",
      offset: Number(p.get("offset")) || 0,
      limit: Number(p.get("limit")) || 60,
    }),
    getMarketMeta(),
  ]);
  return { ...result, syncedAt: meta.syncedAt };
});
