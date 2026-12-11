// Which build the server runs. The page compares it with its own to reload after a deploy.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ build: process.env.APP_BUILD ?? null }, { headers: { "Cache-Control": "no-store" } });
}
