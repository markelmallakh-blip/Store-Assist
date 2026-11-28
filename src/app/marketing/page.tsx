"use client";

import Link from "next/link";
import { useState } from "react";
import type { ActiveAd, MetaStatus, QuickLink } from "@/lib/marketing/types";
import { IconBulb, IconCamera, IconExternal, IconPlus, IconTrash } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, LinkButton, Modal, money, PageHeader, Skeleton, Thumb, useApi, useToast } from "@/components/ui";

type Overview = { meta: MetaStatus; links: QuickLink[] };

const PLATFORMS = ["Meta", "OpenAI", "Google", "TikTok", "Other"];

export default function MarketingPage() {
  const { data, error, loading, reload, setData } = useApi<Overview>("/api/marketing");
  const toast = useToast();

  return (
    <>
      <PageHeader title="Marketing" subtitle="Ads, blog posts for SEO, and social posts" onRefresh={reload} loading={loading} />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Skeleton rows={4} />}

      {data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <ToolCard href="/marketing/seo" title="SEO blog" Icon={IconBulb}>
              Get a ready prompt for ChatGPT or Claude, paste the answer back, and publish a blog post for cupcairo.com written for Google and AI answers, with links to the products it mentions.
            </ToolCard>
            <ToolCard href="/marketing/social" title="Social posts & stories" Icon={IconCamera}>
              Make Instagram and Facebook posts and stories with ChatGPT or Claude in Cupcairo&rsquo;s look, from your brief or from ideas, then post them from here.
            </ToolCard>
          </div>

          <MetaAds meta={data.meta} onChange={(meta) => setData({ ...data, meta })} toast={toast.show} />
          <QuickLinks links={data.links} onChange={(links) => setData({ ...data, links })} toast={toast.show} />
        </div>
      )}
      {toast.node}
    </>
  );
}

function ToolCard({ href, title, Icon, children }: { href: string; title: string; Icon: (p: { className?: string }) => React.ReactNode; children: React.ReactNode }) {
  return (
    <Link href={href} className="group block">
      <Card className="h-full p-4 transition group-hover:border-neon/50">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid size-8 place-items-center rounded-lg bg-neon/10 text-neon">
            <Icon className="size-4" />
          </span>
          {title}
        </div>
        <p className="mt-2 text-sm text-fg-muted">{children}</p>
      </Card>
    </Link>
  );
}

// ── Meta ads ──

function MetaAds({ meta, onChange, toast }: { meta: MetaStatus; onChange: (m: MetaStatus) => void; toast: (t: string, tone?: "ok" | "err") => void }) {
  const [connecting, setConnecting] = useState(false);
  const [ads, setAds] = useState<ActiveAd[] | null>(null);
  const [adsError, setAdsError] = useState<string | null>(null);
  const [loadingAds, setLoadingAds] = useState(false);

  const loadAds = async () => {
    setLoadingAds(true);
    setAdsError(null);
    try {
      setAds((await api<{ ads: ActiveAd[] }>("/api/marketing/meta")).ads);
    } catch (e) {
      setAdsError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingAds(false);
    }
  };

  const disconnect = async () => {
    if (!confirm("Disconnect Meta? Posting and ads will stop working until you connect again.")) return;
    await api("/api/marketing/meta", { json: { action: "disconnect" } });
    setAds(null);
    onChange({ ...meta, connected: false, pageName: null, igUsername: null, adAccountId: null, adAccountName: null });
    toast("Meta disconnected");
  };

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-base font-semibold">Meta ads</h2>
        {meta.connected ? (
          <>
            <Button size="sm" variant="secondary" onClick={loadAds} loading={loadingAds}>
              {ads ? "Refresh ads" : "Show active ads"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConnecting(true)}>
              Change
            </Button>
            <Button size="sm" variant="ghost" onClick={disconnect}>
              Disconnect
            </Button>
          </>
        ) : (
          <Button size="sm" variant="primary" onClick={() => setConnecting(true)}>
            Connect Meta
          </Button>
        )}
      </div>

      {meta.connected ? (
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {meta.pageName && <Badge tone="blue">Facebook: {meta.pageName}</Badge>}
          {meta.igUsername ? <Badge tone="violet">Instagram: @{meta.igUsername}</Badge> : <Badge tone="amber">No Instagram account linked</Badge>}
          {meta.adAccountName ? <Badge tone="accent">Ads: {meta.adAccountName}</Badge> : <Badge tone="amber">No ad account chosen</Badge>}
        </div>
      ) : (
        <p className="mt-1 text-sm text-fg-muted">Connect your Facebook Page, Instagram account and ad account to see active ads and post from here.</p>
      )}

      {adsError && (
        <div className="mt-3">
          <ErrorBox message={adsError} onRetry={loadAds} />
        </div>
      )}
      {ads && ads.length === 0 && (
        <div className="mt-3">
          <Empty title="No active ads right now" />
        </div>
      )}
      {ads && ads.length > 0 && (
        <div className="mt-3 divide-y divide-line">
          {ads.map((ad) => (
            <div key={ad.id} className="flex items-center gap-3 py-2.5">
              <Thumb src={ad.thumbnail} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{ad.name}</div>
                <div className="truncate text-xs text-fg-muted">{[ad.campaign, ad.adset].filter(Boolean).join(" · ")}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-fg-muted tabular-nums">
                  <span>7 days: {money(ad.spend)}</span>
                  <span>{(ad.impressions ?? 0).toLocaleString("en")} views</span>
                  <span>{(ad.clicks ?? 0).toLocaleString("en")} clicks</span>
                  {ad.ctr != null && <span>CTR {ad.ctr.toFixed(2)}%</span>}
                </div>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                {ad.previewUrl && (
                  <LinkButton href={ad.previewUrl} external>
                    Preview
                  </LinkButton>
                )}
                <LinkButton href={ad.managerUrl} external>
                  Ads Manager <IconExternal className="size-3" />
                </LinkButton>
              </div>
            </div>
          ))}
        </div>
      )}

      {connecting && (
        <ConnectMeta
          onClose={() => setConnecting(false)}
          onConnected={(m) => {
            onChange(m);
            setConnecting(false);
            toast("Meta connected");
          }}
        />
      )}
    </Card>
  );
}

type Discovery = {
  me: { name: string };
  pages: { id: string; name: string; igUserId: string | null; igUsername: string | null }[];
  adAccounts: { id: string; name: string; active: boolean }[];
};

function ConnectMeta({ onClose, onConnected }: { onClose: () => void; onConnected: (m: MetaStatus) => void }) {
  const [token, setToken] = useState("");
  const [found, setFound] = useState<Discovery | null>(null);
  const [pageId, setPageId] = useState<string>("");
  const [adId, setAdId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await api<Discovery>("/api/marketing/meta", { json: { action: "discover", token } });
      setFound(d);
      setPageId(d.pages.find((p) => p.igUserId)?.id ?? d.pages[0]?.id ?? "");
      setAdId(d.adAccounts.find((a) => a.active)?.id ?? d.adAccounts[0]?.id ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ meta: MetaStatus }>("/api/marketing/meta", { json: { action: "connect", token, pageId: pageId || null, adAccountId: adId || null } });
      onConnected(r.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Connect Meta"
      onClose={onClose}
      footer={
        found ? (
          <Button variant="primary" onClick={connect} loading={busy}>
            Connect
          </Button>
        ) : (
          <Button variant="primary" onClick={check} loading={busy} disabled={!token.trim()}>
            Check token
          </Button>
        )
      }
    >
      <div className="space-y-3 text-sm">
        <ol className="list-decimal space-y-1 pl-5 text-fg-muted">
          <li>
            In{" "}
            <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noreferrer" className="text-neon underline">
              Meta Business settings → System users
            </a>
            , open (or add) a system user, assign it your Facebook Page, Instagram account and ad account.
          </li>
          <li>
            Click <b>Generate new token</b>, pick your app and tick: ads_read, pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic,
            instagram_content_publish, business_management. Set it to never expire.
          </li>
          <li>Paste the token here.</li>
        </ol>
        <textarea
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            setFound(null);
          }}
          placeholder="Meta access token"
          rows={3}
          className="w-full rounded-xl bg-surface-2 p-3 font-mono text-xs ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon"
        />
        {found && (
          <div className="space-y-3">
            <p className="text-fg-muted">Token works for {found.me.name}.</p>
            <label className="block">
              <span className="text-xs font-medium text-fg-muted">Facebook Page (its Instagram account is used too)</span>
              <select value={pageId} onChange={(e) => setPageId(e.target.value)} className="mt-1 h-10 w-full rounded-xl bg-surface-2 px-3 ring-1 ring-inset ring-line-strong">
                <option value="">None</option>
                {found.pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.igUsername ? ` · @${p.igUsername}` : " · no Instagram linked"}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-fg-muted">Ad account</span>
              <select value={adId} onChange={(e) => setAdId(e.target.value)} className="mt-1 h-10 w-full rounded-xl bg-surface-2 px-3 ring-1 ring-inset ring-line-strong">
                <option value="">None</option>
                {found.adAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.active ? "" : " (inactive)"}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {error && <ErrorBox message={error} />}
      </div>
    </Modal>
  );
}

// ── Quick links ──

function QuickLinks({ links, onChange, toast }: { links: QuickLink[]; onChange: (l: QuickLink[]) => void; toast: (t: string, tone?: "ok" | "err") => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [platform, setPlatform] = useState("Meta");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      const r = await api<{ links: QuickLink[] }>("/api/marketing/links", { json: { action: "add", title, url, platform } });
      onChange(r.links);
      setTitle("");
      setUrl("");
      setAdding(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    const r = await api<{ links: QuickLink[] }>("/api/marketing/links", { json: { action: "remove", id } });
    onChange(r.links);
  };

  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-base font-semibold">Quick links</h2>
        <Button size="sm" variant="secondary" onClick={() => setAdding((v) => !v)}>
          <IconPlus className="size-4" /> Add link
        </Button>
      </div>
      <p className="mt-1 text-sm text-fg-muted">Shortcuts to campaigns, reports and ad platforms (Meta, OpenAI ads later, Google…).</p>

      {adding && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto_auto]">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name (optional)" className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon" />
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong">
            {PLATFORMS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <Button variant="primary" onClick={add} loading={busy} disabled={!url.trim()}>
            Save
          </Button>
        </div>
      )}

      {links.length === 0 && !adding && (
        <div className="mt-3">
          <Empty title="No links yet">Add your Ads Manager, campaign or report links for one-tap access.</Empty>
        </div>
      )}
      {links.length > 0 && (
        <div className="mt-3 divide-y divide-line">
          {links.map((l) => (
            <div key={l.id} className="flex items-center gap-3 py-2">
              <Badge tone={l.platform === "Meta" ? "blue" : l.platform === "OpenAI" ? "green" : "stone"}>{l.platform}</Badge>
              <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                {l.title}
              </a>
              <LinkButton href={l.url} external>
                Open <IconExternal className="size-3" />
              </LinkButton>
              <button onClick={() => remove(l.id)} className="rounded-lg p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-pink" aria-label={`Remove ${l.title}`}>
                <IconTrash className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
