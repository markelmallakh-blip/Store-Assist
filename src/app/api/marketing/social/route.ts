import { handle } from "@/lib/api";
import { metaStatus } from "@/lib/marketing/meta";
import { applySocialAnswer, discardSocial, listSocial, postOption, prepareSocial, productPhotos, setOptionImage } from "@/lib/marketing/social";
import type { Language, SocialKind } from "@/lib/marketing/types";

export const maxDuration = 60;

export const GET = handle(async () => {
  const [drafts, meta] = await Promise.all([listSocial(), metaStatus()]);
  return { drafts, meta };
});

export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as {
    action: "prepare" | "answer" | "image" | "photos" | "post" | "discard";
    draftId?: string;
    optionId?: string;
    kind?: SocialKind;
    language?: Language;
    brief?: string | null;
    text?: string;
    dataUrl?: string;
    refs?: string[];
    caption?: string;
    platforms?: ("facebook" | "instagram")[];
  };
  const draftId = body.draftId ?? "";
  switch (body.action) {
    case "prepare":
      return {
        draft: await prepareSocial({ kind: body.kind === "story" ? "story" : "post", language: body.language === "ar" ? "ar" : "en", brief: body.brief?.trim() || null }),
      };
    case "answer":
      return { draft: await applySocialAnswer(draftId, body.text ?? "") };
    case "image":
      return { draft: await setOptionImage(draftId, body.optionId ?? "", body.dataUrl ?? "") };
    case "photos":
      return { photos: await productPhotos(body.refs ?? []) };
    case "post":
      return postOption({ draftId, optionId: body.optionId ?? "", platforms: body.platforms ?? [], caption: body.caption ?? "", origin: new URL(request.url).origin });
    case "discard":
      return { draft: await discardSocial(draftId) };
    default:
      throw new Error("Unknown action");
  }
});
