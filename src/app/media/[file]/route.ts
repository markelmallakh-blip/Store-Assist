import { readImage } from "@/lib/marketing/media";

/** Generated marketing images, public so Shopify and Meta can download them (ids are unguessable). */
export async function GET(_req: Request, ctx: RouteContext<"/media/[file]">) {
  const { file } = await ctx.params;
  const id = file.replace(/\.jpg$/, "");
  const data = await readImage(id);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(data, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" } });
}
