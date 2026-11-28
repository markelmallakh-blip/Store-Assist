"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Language, MetaStatus, SocialDraft, SocialKind, SocialOption } from "@/lib/marketing/types";
import { IconExternal } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, LinkButton, Modal, PageHeader, Skeleton, timeAgo, useApi, useToast } from "@/components/ui";
import { CopyPrompt, ImageUpload, PasteAnswer, PromptPreview, Step } from "../assistant";

type Data = { drafts: SocialDraft[]; meta: MetaStatus };
type Photo = { ref: string; title: string; image: string | null; url: string };

const field = "w-full rounded-xl bg-surface-2 p-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon";

export default function SocialPage() {
  const { data, error, loading, reload, setData } = useApi<Data>("/api/marketing/social");
  const [kind, setKind] = useState<SocialKind>("post");
  const [language, setLanguage] = useState<Language>("en");
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState<"brief" | "ideas" | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const toast = useToast();

  const put = (d: SocialDraft) => setData((prev) => (prev ? { ...prev, drafts: [d, ...prev.drafts.filter((x) => x.id !== d.id)] } : prev));
  const post = <T,>(json: Record<string, unknown>) => api<T>("/api/marketing/social", { json });

  const prepare = async (mode: "brief" | "ideas") => {
    setBusy(mode);
    setGenError(null);
    try {
      const { draft } = await post<{ draft: SocialDraft }>({ action: "prepare", kind, language, brief: mode === "brief" ? brief : null });
      put(draft);
      setOpenId(draft.id);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const open = data?.drafts.find((d) => d.id === openId) ?? null;
  const recent = (data?.drafts ?? []).filter((d) => d.status !== "discarded").slice(0, 12);

  return (
    <>
      <PageHeader
        title="Social posts & stories"
        subtitle={
          <>
            <Link href="/marketing" className="hover:underline">
              Marketing
            </Link>{" "}
            · Instagram and Facebook, made with your ChatGPT or Claude
          </>
        }
        onRefresh={reload}
        loading={loading}
      />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Skeleton rows={3} />}

      {data && !open && (
        <div className="space-y-4">
          {!data.meta.connected && (
            <div className="rounded-2xl border border-amber/30 bg-amber/10 p-4 text-sm text-amber">
              Connect Meta on the{" "}
              <Link href="/marketing" className="font-medium underline">
                Marketing page
              </Link>{" "}
              to post from here and so the prompt includes your latest captions for the tone. You can still prepare posts without it.
            </div>
          )}

          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Toggle value={kind} onChange={setKind} items={[["post", "Post"], ["story", "Story"]]} label="Type" />
              <Toggle value={language} onChange={setLanguage} items={[["en", "English"], ["ar", "العربية"]]} label="Language" />
            </div>
            <textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              rows={3}
              placeholder="Write a brief, e.g. “Weekend offer: 15% off all Lavazza capsules, warm cosy mood”… or leave it empty and ask for ideas."
              className={`mt-3 ${field}`}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => prepare("brief")} loading={busy === "brief"} disabled={!brief.trim() || busy !== null}>
                Create from my brief
              </Button>
              <Button variant="secondary" onClick={() => prepare("ideas")} loading={busy === "ideas"} disabled={busy !== null}>
                Suggest ideas for me
              </Button>
            </div>
            {genError && (
              <div className="mt-3">
                <ErrorBox message={genError} />
              </div>
            )}
          </Card>

          <section>
            <h2 className="mb-2 text-sm font-semibold text-fg-muted">Recent</h2>
            {recent.length === 0 ? (
              <Empty title="Nothing yet">Your posts and stories appear here.</Empty>
            ) : (
              <Card className="divide-y divide-line">
                {recent.map((d) => {
                  const img = d.options.find((o) => o.image)?.image;
                  return (
                    <button key={d.id} onClick={() => setOpenId(d.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60">
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element -- uploaded image
                        <img src={img} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <div className="size-12 shrink-0 rounded-lg bg-surface-2" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{d.brief || d.options[0]?.caption || "Ideas"}</div>
                        <div className="text-xs text-fg-muted">
                          {d.kind === "story" ? "Story" : "Post"} · {timeAgo(d.createdAt)}
                        </div>
                      </div>
                      {d.status === "posted" ? <Badge tone="green">Posted</Badge> : d.status === "awaiting" ? <Badge tone="amber">Waiting for answer</Badge> : <Badge tone="accent">Draft</Badge>}
                    </button>
                  );
                })}
              </Card>
            )}
          </section>
        </div>
      )}

      {data && open && (
        <DraftView
          draft={open}
          meta={data.meta}
          onBack={() => setOpenId(null)}
          onAnswer={async (text) => put((await post<{ draft: SocialDraft }>({ action: "answer", draftId: open.id, text })).draft)}
          onImage={async (optionId, dataUrl) => put((await post<{ draft: SocialDraft }>({ action: "image", draftId: open.id, optionId, dataUrl })).draft)}
          onDiscard={async () => {
            put((await post<{ draft: SocialDraft }>({ action: "discard", draftId: open.id })).draft);
            setOpenId(null);
            toast.show("Discarded");
          }}
          onPost={async (optionId, caption, platforms) => {
            const r = await post<{ draft: SocialDraft; results: { platform: string }[]; errors: string[] }>({ action: "post", draftId: open.id, optionId, caption, platforms });
            put(r.draft);
            if (r.results.length) toast.show(`Posted on ${r.results.map((x) => (x.platform === "instagram" ? "Instagram" : "Facebook")).join(" and ")}`);
            return r.errors;
          }}
        />
      )}
      {toast.node}
    </>
  );
}

function Toggle<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) {
  return (
    <div className="flex rounded-xl bg-surface-2 p-1 ring-1 ring-inset ring-line-strong" role="group" aria-label={label}>
      {items.map(([v, text]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          aria-pressed={value === v}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${value === v ? "bg-neon text-neon-ink" : "text-fg-muted hover:text-fg"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const fullCaption = (o: SocialOption) => [o.caption.trim(), o.hashtags.length ? o.hashtags.map((h) => `#${h}`).join(" ") : ""].filter(Boolean).join("\n\n");

function DraftView(props: {
  draft: SocialDraft;
  meta: MetaStatus;
  onBack: () => void;
  onAnswer: (text: string) => Promise<void>;
  onImage: (optionId: string, dataUrl: string) => Promise<void>;
  onDiscard: () => Promise<void>;
  onPost: (optionId: string, caption: string, platforms: ("facebook" | "instagram")[]) => Promise<string[]>;
}) {
  const { draft: d } = props;
  const [posting, setPosting] = useState<SocialOption | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const refsKey = [...new Set(d.options.flatMap((o) => o.productRefs))].join(",");

  useEffect(() => {
    if (!refsKey) return;
    let cancelled = false;
    api<{ photos: Photo[] }>("/api/marketing/social", { json: { action: "photos", refs: refsKey.split(",") } })
      .then((r) => !cancelled && setPhotos(r.photos))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refsKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={props.onBack}>
          ← Back
        </Button>
        <div className="min-w-0 flex-1 truncate text-sm text-fg-muted">
          {d.kind === "story" ? "Story" : "Post"} · {d.language === "ar" ? "Arabic" : "English"} · {d.brief ? `“${d.brief}”` : "Ideas"}
        </div>
        {d.status !== "posted" && (
          <Button size="sm" variant="ghost" onClick={props.onDiscard}>
            Discard
          </Button>
        )}
      </div>

      {d.posted.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-green/30 bg-green/10 p-3 text-sm text-green">
          Posted:
          {d.posted.map((p) =>
            p.url ? (
              <LinkButton key={p.id} href={p.url} external>
                {p.platform === "instagram" ? "Instagram" : "Facebook"} <IconExternal className="size-3" />
              </LinkButton>
            ) : (
              <Badge key={p.id} tone="green">
                {p.platform === "instagram" ? "Instagram" : "Facebook"}
              </Badge>
            ),
          )}
        </div>
      )}

      {d.status === "awaiting" ? (
        <Card className="space-y-4 p-4">
          <Step n={1} title="Copy the prompt and paste it into ChatGPT or Claude">
            <CopyPrompt prompt={d.prompt} />
            <p className="text-xs text-fg-muted">For the best match with your look, also attach 2–3 screenshots of your Instagram feed in the same message.</p>
            <PromptPreview prompt={d.prompt} />
          </Step>
          <Step n={2} title="Paste the answer back here">
            <PasteAnswer onSubmit={props.onAnswer} button="Show options" />
          </Step>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {d.options.map((o, i) => (
              <OptionCard
                key={o.id}
                n={i + 1}
                option={o}
                kind={d.kind}
                rtl={d.language === "ar"}
                photos={photos.filter((p) => o.productRefs.includes(p.ref))}
                onImage={(dataUrl) => props.onImage(o.id, dataUrl)}
                onUse={() => setPosting(o)}
              />
            ))}
          </div>
          <Card className="p-4">
            <details>
              <summary className="cursor-pointer text-sm font-medium">Want changes?</summary>
              <p className="mt-2 text-xs text-fg-muted">Tell ChatGPT what to change in the same chat, then paste its new answer here. Images you already uploaded stay.</p>
              <div className="mt-2">
                <PasteAnswer onSubmit={props.onAnswer} button="Update options" />
              </div>
              <div className="mt-3">
                <PromptPreview prompt={d.prompt} />
              </div>
            </details>
          </Card>
        </>
      )}

      {posting && (
        <PostModal
          option={posting}
          kind={d.kind}
          meta={props.meta}
          onClose={() => setPosting(null)}
          onPost={async (caption, platforms) => {
            const errors = await props.onPost(posting.id, caption, platforms);
            if (!errors.length) setPosting(null);
            return errors;
          }}
        />
      )}
    </div>
  );
}

function OptionCard(props: { n: number; option: SocialOption; kind: SocialKind; rtl: boolean; photos: Photo[]; onImage: (dataUrl: string) => Promise<void>; onUse: () => void }) {
  const { option: o } = props;
  const size = props.kind === "story" ? "vertical 9:16" : "square 1:1";
  return (
    <Card className="flex flex-col overflow-hidden">
      <div className={`relative w-full bg-surface-2 ${props.kind === "story" ? "aspect-[9/16]" : "aspect-square"}`}>
        {o.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded image
          <img src={o.image} alt={`Option ${props.n}`} className="absolute inset-0 size-full object-cover" />
        ) : (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-fg-muted">Upload the image ChatGPT made for this option</div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">Option {props.n}</span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-3">
        <div>
          <p className="whitespace-pre-line text-sm" dir={props.rtl ? "rtl" : undefined}>
            {o.caption || <span className="text-fg-subtle">(no caption)</span>}
          </p>
          {o.hashtags.length > 0 && <p className="mt-1 text-xs text-cyan">{o.hashtags.map((h) => `#${h}`).join(" ")}</p>}
        </div>
        {props.photos.length > 0 && (
          <div>
            <div className="text-xs text-fg-muted">Product photos to attach in ChatGPT for accurate packaging:</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {props.photos.map((p) =>
                p.image ? (
                  <a key={p.ref} href={p.image.replace(/[?&]width=\d+/, "")} target="_blank" rel="noreferrer" title={`Open ${p.title}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- Shopify CDN photo */}
                    <img src={p.image} alt={p.title} className="size-11 rounded-lg bg-white object-contain" />
                  </a>
                ) : null,
              )}
            </div>
          </div>
        )}
        <div className="flex-1" />
        <div className="flex flex-wrap items-start gap-2">
          {o.imagePrompt && <CopyPromptSmall prompt={`Create one ${size} image: ${o.imagePrompt}`} />}
          <ImageUpload onUpload={props.onImage} label={o.image ? "Replace image" : "Upload image"} />
          <Button size="sm" variant="primary" onClick={props.onUse} disabled={!o.image}>
            Post this
          </Button>
        </div>
      </div>
    </Card>
  );
}

function CopyPromptSmall({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(prompt).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? "Copied" : "Copy image prompt"}
    </Button>
  );
}

function PostModal(props: {
  option: SocialOption;
  kind: SocialKind;
  meta: MetaStatus;
  onClose: () => void;
  onPost: (caption: string, platforms: ("facebook" | "instagram")[]) => Promise<string[]>;
}) {
  const { meta } = props;
  const [caption, setCaption] = useState(fullCaption(props.option));
  const [fb, setFb] = useState(Boolean(meta.pageId));
  const [ig, setIg] = useState(Boolean(meta.igUserId));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const go = async () => {
    setBusy(true);
    setErrors([]);
    try {
      setErrors(await props.onPost(caption, [...(fb ? (["facebook"] as const) : []), ...(ig ? (["instagram"] as const) : [])]));
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={props.kind === "story" ? "Post the story" : "Post"}
      onClose={props.onClose}
      footer={
        <Button variant="primary" onClick={go} loading={busy} disabled={!meta.connected || (!fb && !ig)}>
          {props.kind === "story" ? "Post story now" : "Post now"}
        </Button>
      }
    >
      <div className="space-y-3 text-sm">
        {!meta.connected && <ErrorBox message="Connect Meta on the Marketing page first." />}
        {props.option.image && (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded image
          <img src={props.option.image} alt="" className="mx-auto max-h-64 rounded-xl" />
        )}
        {props.kind === "post" ? (
          <label className="block">
            <span className="text-xs font-medium text-fg-muted">Caption (you can edit it)</span>
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} className={`mt-1 ${field}`} />
          </label>
        ) : (
          <p className="text-fg-muted">Stories are posted as the image only.</p>
        )}
        <div className="flex flex-wrap gap-4">
          <label className={`flex items-center gap-2 ${meta.pageId ? "" : "opacity-50"}`}>
            <input type="checkbox" checked={fb} disabled={!meta.pageId} onChange={(e) => setFb(e.target.checked)} className="accent-[#c5ff3c]" />
            Facebook{meta.pageName ? ` · ${meta.pageName}` : ""}
          </label>
          <label className={`flex items-center gap-2 ${meta.igUserId ? "" : "opacity-50"}`}>
            <input type="checkbox" checked={ig} disabled={!meta.igUserId} onChange={(e) => setIg(e.target.checked)} className="accent-[#c5ff3c]" />
            Instagram{meta.igUsername ? ` · @${meta.igUsername}` : ""}
          </label>
        </div>
        <p className="text-xs text-fg-subtle">This publishes right away on the live accounts.</p>
        {errors.map((e) => (
          <ErrorBox key={e} message={e} />
        ))}
      </div>
    </Modal>
  );
}
