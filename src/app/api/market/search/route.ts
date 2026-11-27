import { handle } from "@/lib/api";
import { searchCompetitor } from "@/lib/market";

/** Search one competitor's synced catalog, for picking the right listing by hand. */
export const GET = handle(async (request: Request) => {
  const params = new URL(request.url).searchParams;
  return { items: await searchCompetitor(params.get("competitor") ?? "", params.get("q") ?? "") };
});
