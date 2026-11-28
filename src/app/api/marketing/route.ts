import { handle } from "@/lib/api";
import { listLinks } from "@/lib/marketing/links";
import { metaStatus } from "@/lib/marketing/meta";

export const GET = handle(async () => {
  const [meta, links] = await Promise.all([metaStatus(), listLinks()]);
  return { meta, links };
});
