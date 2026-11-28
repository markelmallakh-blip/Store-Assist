"use client";

import Link from "next/link";
import { useState } from "react";
import { articleHtml } from "@/lib/marketing/render";
import type { BlogDraft, Language } from "@/lib/marketing/types";
import { IconExternal } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, LinkButton, money, PageHeader, Skeleton, timeAgo, useApi, useToast } from "@/components/ui";
import { CopyPrompt, ImageUpload, PasteAnswer, PromptPreview, Step } from "../assistant";

type Data = { drafts: BlogDraft[]; blogs: { id: string; title: string; handle: string }[]; blogError: string | null };

export default function SeoPage() {
  const { data, error, loading, reload, setData } = useApi<Data>("/api/marketing/blog");
  const [language, setLanguage] = useState<Language>("en");
  const [openId, setOpenId] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const toast = useToast();

  const put = (d: BlogDraft) => setData((prev) => (prev ? { ...prev, drafts: [d, ...prev.drafts.filter((x) => x.id !== d.id)] } : prev));
  const call = async (json: Record<string, unknown>) => (await api<{ draft: BlogDraft }>("/api/marketing/blog", { json })).draft;

  const prepare = async (lang: Language, skipTopicKey?: string) => {
    setPreparing(true);
    setGenError(null);
    try {
      const d = await call({ action: "prepare", language: lang, skipTopicKey });
      put(d);
      setOpenId(d.id);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setPreparing(false);
    }
  };

  const drafts = data?.drafts ?? [];
  const open = drafts.find((d) => d.id === openId) ?? null;

  if (open) {
    return (
      <>
        <DraftView
          draft={open}
          blogs={data?.blogs ?? []}
          blogError={data?.blogError ?? null}
          onBack={() => setOpenId(null)}
          onAnswer={async (text) => put(await call({ action: "answer", id: open.id, text }))}
          onImage={async (dataUrl) => put(await call({ action: "image", id: open.id, dataUrl }))}
          onRegenerate={async () => {
            const old = open;
            put(await call({ action: "discard", id: old.id }));
            await prepare(old.language, old.topicKey).catch((e) => toast.show(e instanceof Error ? e.message : String(e), "err"));
          }}
          onDiscard={async () => {
            put(await call({ action: "discard", id: open.id }));
            setOpenId(null);
            toast.show("Draft discarded");
          }}
          onPublish={async (blogId) => {
            try {
              put(await call({ action: "publish", id: open.id, blogId }));
              toast.show("Published on the live website");
            } catch (e) {
              toast.show(e instanceof Error ? e.message : String(e), "err");
            }
          }}
        />
        {toast.node}
      </>
    );
  }

  const waiting = drafts.filter((d) => d.status === "ready" || d.status === "awaiting");
  const published = drafts.filter((d) => d.status === "published");

  return (
    <>
      <PageHeader
        title="SEO blog"
        subtitle={
          <>
            <Link href="/marketing" className="hover:underline">
              Marketing
            </Link>{" "}
            · new blog posts for cupcairo.com, written for Google and AI answers
          </>
        }
        onRefresh={reload}
        loading={loading}
      />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Skeleton rows={3} />}

      {data && (
        <div className="space-y-4">
          {data.blogError && <div className="rounded-2xl border border-amber/30 bg-amber/10 p-4 text-sm text-amber">{data.blogError}</div>}

          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">Generate a blog post</h2>
                <p className="text-sm text-fg-muted">
                  We pick a topic you haven&rsquo;t covered from the products you sell, check what people in Egypt search, and prepare one prompt. You paste it into your
                  own ChatGPT or Claude, paste the answer back, add the image, and publish. No paid API.
                </p>
              </div>
              <LangSwitch value={language} onChange={setLanguage} />
              <Button variant="primary" onClick={() => prepare(language).catch(() => undefined)} loading={preparing}>
                Generate blog
              </Button>
            </div>
            {genError && (
              <div className="mt-3">
                <ErrorBox message={genError} />
              </div>
            )}
          </Card>

          <section>
            <h2 className="mb-2 text-sm font-semibold text-fg-muted">Waiting for review</h2>
            {waiting.length === 0 ? <Empty title="No drafts">Your posts appear here until you publish or discard them.</Empty> : <DraftList drafts={waiting} onOpen={setOpenId} />}
          </section>
          {published.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-fg-muted">Published</h2>
              <DraftList drafts={published} onOpen={setOpenId} />
            </section>
          )}
        </div>
      )}
      {toast.node}
    </>
  );
}

function LangSwitch({ value, onChange }: { value: Language; onChange: (l: Language) => void }) {
  return (
    <div className="flex rounded-xl bg-surface-2 p-1 ring-1 ring-inset ring-line-strong" role="group" aria-label="Language">
      {(["en", "ar"] as const).map((l) => (
        <button
          key={l}
          onClick={() => onChange(l)}
          aria-pressed={value === l}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${value === l ? "bg-neon text-neon-ink" : "text-fg-muted hover:text-fg"}`}
        >
          {l === "en" ? "English" : "العربية"}
        </button>
      ))}
    </div>
  );
}

function DraftList({ drafts, onOpen }: { drafts: BlogDraft[]; onOpen: (id: string) => void }) {
  return (
    <Card className="divide-y divide-line">
      {drafts.map((d) => (
        <button key={d.id} onClick={() => onOpen(d.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60">
          {d.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- uploaded hero image
            <img src={d.image} alt="" className="h-12 w-18 shrink-0 rounded-lg object-cover" />
          ) : (
            <div className="h-12 w-18 shrink-0 rounded-lg bg-surface-2" />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">
              <bdi>{d.title || d.topic}</bdi>
            </div>
            <div className="text-xs text-fg-muted">
              {d.language === "ar" ? "Arabic" : "English"} · {d.publishedAt ? `published ${timeAgo(d.publishedAt)}` : `made ${timeAgo(d.createdAt)}`}
            </div>
          </div>
          {d.status === "awaiting" ? <Badge tone="amber">Waiting for answer</Badge> : d.status === "published" ? <Badge tone="green">Live</Badge> : <Badge tone="accent">Review</Badge>}
        </button>
      ))}
    </Card>
  );
}

function DraftView(props: {
  draft: BlogDraft;
  blogs: { id: string; title: string }[];
  blogError: string | null;
  onBack: () => void;
  onAnswer: (text: string) => Promise<void>;
  onImage: (dataUrl: string) => Promise<void>;
  onRegenerate: () => Promise<void>;
  onDiscard: () => Promise<void>;
  onPublish: (blogId: string | null) => Promise<void>;
}) {
  const { draft: d, blogs } = props;
  const [blogId, setBlogId] = useState<string>(blogs[0]?.id ?? "");
  const [busy, setBusy] = useState<"publish" | "regen" | "discard" | null>(null);
  const rtl = d.language === "ar";
  const editable = d.status === "awaiting" || d.status === "ready";

  const act = (k: "publish" | "regen" | "discard", fn: () => Promise<void>) => async () => {
    setBusy(k);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={props.onBack}>
          ← Back
        </Button>
        <div className="flex-1" />
        {d.status === "published" ? <Badge tone="green">Live on the website</Badge> : <Badge tone="accent">Draft · not published</Badge>}
      </div>

      {d.status === "awaiting" && (
        <Card className="space-y-4 p-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Topic</div>
            <div className="mt-0.5 text-lg font-semibold">
              <bdi>{d.topic}</bdi>
            </div>
            <div className="text-sm text-fg-muted">
              {d.language === "ar" ? "Arabic" : "English"} · {d.products.length} products to link · {d.searchedPhrases.length} real Google searches
            </div>
          </div>
          <Step n={1} title="Copy the prompt and paste it into ChatGPT or Claude">
            <CopyPrompt prompt={d.prompt} />
            <PromptPreview prompt={d.prompt} />
          </Step>
          <Step n={2} title="Paste the answer back here">
            <PasteAnswer onSubmit={props.onAnswer} />
          </Step>
          <p className="text-xs text-fg-subtle">ChatGPT also makes the hero image in the same chat. Download it; you&rsquo;ll upload it after the preview.</p>
        </Card>
      )}

      {d.status !== "awaiting" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card className="overflow-hidden">
            {d.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- uploaded hero image
              <img src={d.image} alt={d.imageAlt} className="aspect-[3/2] w-full object-cover" />
            ) : (
              <div className="grid aspect-[3/2] w-full place-items-center bg-surface-2 p-6 text-center text-sm text-fg-muted">
                {editable ? "Upload the hero image ChatGPT made (on the right)" : "No hero image"}
              </div>
            )}
            <div className="p-4 sm:p-6" dir={rtl ? "rtl" : undefined} lang={d.language}>
              <h1 className={`text-2xl font-semibold leading-tight ${rtl ? "text-right" : ""}`}>{d.title || d.topic}</h1>
              {d.excerpt && <p className="mt-2 text-fg-muted">{d.excerpt}</p>}
              {d.bodyHtml && <div className="article-preview mt-4" dangerouslySetInnerHTML={{ __html: articleHtml(d, { forPreview: true }) }} />}
            </div>
          </Card>

          <div className="space-y-3">
            {editable && (
              <Card className="space-y-2 p-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Hero image</h2>
                {!d.image && d.imagePrompt && (
                  <>
                    <p className="text-xs text-fg-muted">If ChatGPT didn&rsquo;t make it yet, ask it with this prompt:</p>
                    <CopyPrompt prompt={`Create one landscape 3:2 photo: ${d.imagePrompt}. Bright, appetizing, premium e-commerce photography, natural light, no text, no logos.`} label="Copy image prompt" />
                  </>
                )}
                <ImageUpload onUpload={props.onImage} label={d.image ? "Replace image" : "Upload image"} />
              </Card>
            )}
            <Card className="p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Google preview</h2>
              <div className="mt-2" dir={rtl ? "rtl" : undefined}>
                <div className="text-xs text-fg-muted">cupcairo.com › blogs › {d.slug || "…"}</div>
                <div className="mt-0.5 text-base text-cyan">{d.metaTitle || d.title}</div>
                <div className="mt-0.5 text-sm text-fg-muted">{d.metaDescription}</div>
              </div>
            </Card>
            <Card className="p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Keywords</h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone="accent">{d.primaryKeyword}</Badge>
                {d.keywords
                  .filter((k) => k !== d.primaryKeyword)
                  .slice(0, 14)
                  .map((k) => (
                    <Badge key={k}>{k}</Badge>
                  ))}
              </div>
            </Card>
            <Card className="p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Products in this post</h2>
              <div className="mt-2 space-y-2">
                {d.products.map((p) => (
                  <a key={p.ref} href={p.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm hover:underline">
                    {p.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Shopify CDN photo
                      <img src={p.image} alt="" className="size-9 shrink-0 rounded-lg bg-white object-contain" />
                    ) : (
                      <div className="size-9 rounded-lg bg-surface-2" />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      <bdi>{p.title}</bdi>
                    </span>
                    <span className="shrink-0 text-xs text-fg-muted tabular-nums">{money(p.price)}</span>
                  </a>
                ))}
              </div>
            </Card>
            {editable && (
              <Card className="p-4">
                <details>
                  <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-fg-muted">Change the text</summary>
                  <p className="mt-2 text-xs text-fg-muted">Ask ChatGPT for changes in the same chat, then paste its new answer here.</p>
                  <div className="mt-2">
                    <PasteAnswer onSubmit={props.onAnswer} button="Update preview" />
                  </div>
                </details>
              </Card>
            )}
            {d.publishedUrl && (
              <LinkButton href={d.publishedUrl} external className="w-full">
                Open the live post <IconExternal className="size-3" />
              </LinkButton>
            )}
          </div>
        </div>
      )}

      {editable && (
        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-4 rounded-2xl border border-line bg-surface/95 shadow-lg shadow-black/30 backdrop-blur md:bottom-4">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            {props.blogError ? (
              <span className="min-w-0 flex-1 text-xs text-amber">Publishing needs blog access on the Shopify app — see the yellow note on the SEO blog page.</span>
            ) : blogs.length > 1 ? (
              <select value={blogId} onChange={(e) => setBlogId(e.target.value)} className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong" aria-label="Blog">
                {blogs.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex-1" />
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" onClick={act("discard", props.onDiscard)} loading={busy === "discard"} disabled={busy !== null}>
                Discard
              </Button>
              <Button variant="secondary" onClick={act("regen", props.onRegenerate)} loading={busy === "regen"} disabled={busy !== null}>
                Regenerate
              </Button>
              <Button
                variant="primary"
                onClick={act("publish", () => props.onPublish(blogId || null))}
                loading={busy === "publish"}
                disabled={busy !== null || d.status !== "ready" || Boolean(props.blogError)}
              >
                Publish
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
