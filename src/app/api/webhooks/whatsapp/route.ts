import { after, NextResponse } from "next/server";
import { config } from "@/lib/config";
import { handleWebhook } from "@/lib/confirm/flow";
import { parseWebhook, verifySignature, verifyWebhookToken } from "@/lib/confirm/whatsapp";

export const maxDuration = 60;

/** Meta's one-time check when the webhook URL is saved in the Meta app. */
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  if (p.get("hub.mode") === "subscribe" && config.whatsapp.verifyToken && p.get("hub.verify_token") === config.whatsapp.verifyToken) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("forbidden", { status: 403 });
}

/** Customer replies and delivery statuses. Stored as data only; nobody chats with the customer. */
export async function POST(request: Request) {
  const body = await request.text();
  // Meta signs with the app secret; 360dialog sends the token we set when connecting its webhook.
  if (!verifySignature(body, request.headers.get("x-hub-signature-256")) && !verifyWebhookToken(request.headers.get("x-webhook-token"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  const { messages, statuses } = parseWebhook(JSON.parse(body));
  if (messages.length || statuses.length) {
    // Answer right away (360dialog retries after 5 s); process after the response.
    after(async () => {
      try {
        await handleWebhook(messages, statuses);
      } catch (e) {
        console.error("[whatsapp webhook]", e);
      }
    });
  }
  return NextResponse.json({ ok: true });
}
