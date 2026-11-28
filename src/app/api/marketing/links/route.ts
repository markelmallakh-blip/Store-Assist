import { handle } from "@/lib/api";
import { addLink, removeLink } from "@/lib/marketing/links";

export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as { action: "add"; title: string; url: string; platform: string } | { action: "remove"; id: string };
  if (body.action === "add") return { links: await addLink(body) };
  if (body.action === "remove") return { links: await removeLink(body.id) };
  throw new Error("Unknown action");
});
