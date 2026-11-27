import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { syncMarket } from "@/lib/market";

export const maxDuration = 300;

/** Daily market-price sync, called by netlify/functions/daily-sync.mts with "Authorization: Bearer <cron secret>". */
export async function GET(request: Request) {
  if (!config.cronSecret || request.headers.get("authorization") !== `Bearer ${config.cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await syncMarket());
}
