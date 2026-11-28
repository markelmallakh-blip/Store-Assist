import { handle } from "@/lib/api";
import { activeAds, connectMeta, disconnectMeta, discover } from "@/lib/marketing/meta";

export const maxDuration = 60;

/** Active ads on the connected ad account. */
export const GET = handle(async () => ({ ads: await activeAds() }));

export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as
    | { action: "discover"; token: string }
    | { action: "connect"; token: string; pageId: string | null; adAccountId: string | null }
    | { action: "disconnect" };
  if (body.action === "discover") return discover(body.token);
  if (body.action === "connect") return { meta: await connectMeta(body) };
  if (body.action === "disconnect") {
    await disconnectMeta();
    return { ok: true };
  }
  throw new Error("Unknown action");
});
