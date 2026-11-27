import { getReceipt } from "@/lib/purchase-log";

/** Receipt photo for a purchase in the log. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const data = id ? await getReceipt(id) : null;
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(data, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } });
}
