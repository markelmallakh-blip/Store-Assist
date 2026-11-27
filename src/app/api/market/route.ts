import { handle } from "@/lib/api";
import { loadMarket } from "@/lib/market";

export const GET = handle(async () => loadMarket());
