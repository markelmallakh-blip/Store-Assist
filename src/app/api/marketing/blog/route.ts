import { handle } from "@/lib/api";
import { applyAnswer, discardDraft, listDrafts, prepareDraft, publishDraft, setDraftImage } from "@/lib/marketing/blog";
import { listBlogs } from "@/lib/marketing/store";
import type { Language } from "@/lib/marketing/types";

export const maxDuration = 60;

export const GET = handle(async () => {
  const drafts = await listDrafts();
  let blogs: { id: string; title: string; handle: string }[] = [];
  let blogError: string | null = null;
  try {
    blogs = await listBlogs();
  } catch (e) {
    blogError = e instanceof Error ? e.message : String(e);
  }
  return { drafts, blogs, blogError };
});

export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as {
    action: "prepare" | "answer" | "image" | "publish" | "discard";
    id?: string;
    language?: Language;
    skipTopicKey?: string;
    text?: string;
    dataUrl?: string;
    blogId?: string | null;
  };
  const id = body.id ?? "";
  switch (body.action) {
    case "prepare":
      return { draft: await prepareDraft(body.language === "ar" ? "ar" : "en", body.skipTopicKey) };
    case "answer":
      return { draft: await applyAnswer(id, body.text ?? "") };
    case "image":
      return { draft: await setDraftImage(id, body.dataUrl ?? "") };
    case "publish":
      return { draft: await publishDraft(id, body.blogId ?? null, new URL(request.url).origin) };
    case "discard":
      return { draft: await discardDraft(id) };
    default:
      throw new Error("Unknown action");
  }
});
