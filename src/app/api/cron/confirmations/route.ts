import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { runCycle } from "@/lib/confirm/flow";

export const maxDuration = 120;

/** Called every 10 minutes by netlify/functions/confirm-cycle.mts: new orders, reminders, no-replies. */
export async function GET(request: Request) {
  if (!config.cronSecret || request.headers.get("authorization") !== `Bearer ${config.cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runCycle());
}
