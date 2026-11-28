import { readJson, writeJson } from "@/lib/app-store";
import type { ActiveAd, MetaStatus } from "./types";

/**
 * Meta (Facebook + Instagram + Ads) through the Graph API.
 * Connected from the Marketing page with an access token; we keep the token, the chosen Page
 * (and its Page token), the linked Instagram account and the ad account in the dashboard's storage.
 */

const VERSION = () => process.env.META_GRAPH_VERSION || "v24.0";
const KEY = "marketing/meta.json";

type Saved = {
  userToken: string;
  pageId: string | null;
  pageName: string | null;
  pageToken: string | null;
  igUserId: string | null;
  igUsername: string | null;
  adAccountId: string | null;
  adAccountName: string | null;
  connectedAt: string;
};

async function graph<T>(path: string, token: string, init?: { method?: "GET" | "POST"; params?: Record<string, string> }): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${VERSION()}/${path.replace(/^\//, "")}`);
  const method = init?.method ?? "GET";
  const body = new URLSearchParams({ ...(init?.params ?? {}), access_token: token });
  if (method === "GET") body.forEach((v, k) => url.searchParams.set(k, v));
  const res = await fetch(url, { method, body: method === "POST" ? body : undefined, cache: "no-store", signal: AbortSignal.timeout(25_000) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message: string; code?: number; error_subcode?: number } };
  if (!res.ok || json.error) {
    const m = json.error?.message ?? `Meta answered ${res.status}`;
    if (json.error?.code === 190) throw new Error(`The Meta token has expired or was revoked. Connect Meta again. (${m})`);
    if (json.error?.code === 10 || json.error?.code === 200) throw new Error(`The Meta token is missing a permission: ${m}`);
    throw new Error(m);
  }
  return json;
}

async function saved(): Promise<Saved | null> {
  const s = await readJson<Saved | null>(KEY, null);
  if (s) return s;
  // Optional: configure with environment variables instead of the Connect button.
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) return null;
  return {
    userToken: token,
    pageId: process.env.META_PAGE_ID || null,
    pageName: null,
    pageToken: process.env.META_PAGE_TOKEN || null,
    igUserId: process.env.META_IG_USER_ID || null,
    igUsername: null,
    adAccountId: process.env.META_AD_ACCOUNT_ID || null,
    adAccountName: null,
    connectedAt: "",
  };
}

export async function metaStatus(): Promise<MetaStatus> {
  const s = await saved();
  return {
    connected: Boolean(s),
    pageName: s?.pageName ?? null,
    pageId: s?.pageId ?? null,
    igUsername: s?.igUsername ?? null,
    igUserId: s?.igUserId ?? null,
    adAccountId: s?.adAccountId ?? null,
    adAccountName: s?.adAccountName ?? null,
    connectedAt: s?.connectedAt || null,
    error: null,
  };
}

type PageRow = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } };
type AdAccountRow = { id: string; name: string; account_status: number };

/** What a token can reach, so the person can pick the Page and ad account. */
export async function discover(token: string) {
  const t = token.trim();
  if (t.length < 50) throw new Error("That doesn't look like a Meta access token. Copy the whole token.");
  const [me, pages, ads] = await Promise.all([
    graph<{ id: string; name: string }>("me", t, { params: { fields: "id,name" } }),
    graph<{ data: PageRow[] }>("me/accounts", t, { params: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" } }).catch(
      () => ({ data: [] as PageRow[] }),
    ),
    graph<{ data: AdAccountRow[] }>("me/adaccounts", t, { params: { fields: "id,name,account_status", limit: "50" } }).catch(() => ({ data: [] as AdAccountRow[] })),
  ]);
  return {
    me,
    pages: pages.data.map((p) => ({ id: p.id, name: p.name, igUserId: p.instagram_business_account?.id ?? null, igUsername: p.instagram_business_account?.username ?? null })),
    adAccounts: ads.data.map((a) => ({ id: a.id, name: a.name, active: a.account_status === 1 })),
  };
}

export async function connectMeta(input: { token: string; pageId: string | null; adAccountId: string | null }) {
  const token = input.token.trim();
  const pages = await graph<{ data: PageRow[] }>("me/accounts", token, {
    params: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" },
  }).catch(() => ({ data: [] as PageRow[] }));
  const page = pages.data.find((p) => p.id === input.pageId) ?? null;
  if (input.pageId && !page) throw new Error("This token can't manage that Facebook Page.");
  let adAccountName: string | null = null;
  if (input.adAccountId) {
    const a = await graph<{ name: string }>(input.adAccountId, token, { params: { fields: "name" } });
    adAccountName = a.name;
  }
  const value: Saved = {
    userToken: token,
    pageId: page?.id ?? null,
    pageName: page?.name ?? null,
    pageToken: page?.access_token ?? null,
    igUserId: page?.instagram_business_account?.id ?? null,
    igUsername: page?.instagram_business_account?.username ?? null,
    adAccountId: input.adAccountId,
    adAccountName,
    connectedAt: new Date().toISOString(),
  };
  await writeJson(KEY, value);
  return metaStatus();
}

export async function disconnectMeta() {
  await writeJson(KEY, null);
}

async function need() {
  const s = await saved();
  if (!s) throw new Error("Connect Meta first (Marketing → Meta ads → Connect).");
  return s;
}

// ── Ads ──

type AdRow = {
  id: string;
  name: string;
  effective_status: string;
  preview_shareable_link?: string;
  campaign?: { name: string };
  adset?: { name: string };
  creative?: { thumbnail_url?: string; image_url?: string; body?: string; title?: string };
  insights?: { data: { spend?: string; impressions?: string; clicks?: string; ctr?: string }[] };
};

export async function activeAds(): Promise<ActiveAd[]> {
  const s = await need();
  if (!s.adAccountId) throw new Error("No ad account chosen. Connect Meta again and pick your ad account.");
  const act = s.adAccountId.startsWith("act_") ? s.adAccountId : `act_${s.adAccountId}`;
  const data = await graph<{ data: AdRow[] }>(`${act}/ads`, s.userToken, {
    params: {
      fields:
        "id,name,effective_status,preview_shareable_link,campaign{name},adset{name},creative{thumbnail_url,image_url,body,title},insights.date_preset(last_7d){spend,impressions,clicks,ctr}",
      effective_status: JSON.stringify(["ACTIVE"]),
      limit: "100",
    },
  });
  const accountNum = act.replace("act_", "");
  return data.data.map((a) => {
    const ins = a.insights?.data?.[0];
    const num = (v?: string) => (v == null ? null : Number(v));
    return {
      id: a.id,
      name: a.name,
      status: a.effective_status,
      campaign: a.campaign?.name ?? null,
      adset: a.adset?.name ?? null,
      thumbnail: a.creative?.thumbnail_url ?? a.creative?.image_url ?? null,
      text: a.creative?.body ?? a.creative?.title ?? null,
      spend: num(ins?.spend),
      impressions: num(ins?.impressions),
      clicks: num(ins?.clicks),
      ctr: num(ins?.ctr),
      previewUrl: a.preview_shareable_link ?? null,
      managerUrl: `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${accountNum}&selected_ad_ids=${a.id}`,
    };
  });
}

// ── Our recent posts (for the look and feel) ──

export type RecentPost = { caption: string; image: string | null; when: string; source: "instagram" | "facebook" };

export async function recentPosts(): Promise<RecentPost[]> {
  const s = await need();
  const out: RecentPost[] = [];
  if (s.igUserId) {
    const ig = await graph<{ data: { caption?: string; media_type: string; media_url?: string; thumbnail_url?: string; timestamp: string }[] }>(
      `${s.igUserId}/media`,
      s.pageToken ?? s.userToken,
      { params: { fields: "caption,media_type,media_url,thumbnail_url,timestamp", limit: "12" } },
    ).catch(() => ({ data: [] }));
    for (const m of ig.data) {
      out.push({ caption: m.caption ?? "", image: m.media_type === "VIDEO" ? (m.thumbnail_url ?? null) : (m.media_url ?? null), when: m.timestamp, source: "instagram" });
    }
  }
  if (s.pageId && out.length < 6) {
    const fb = await graph<{ data: { message?: string; full_picture?: string; created_time: string }[] }>(`${s.pageId}/posts`, s.pageToken ?? s.userToken, {
      params: { fields: "message,full_picture,created_time", limit: "10" },
    }).catch(() => ({ data: [] }));
    for (const p of fb.data) out.push({ caption: p.message ?? "", image: p.full_picture ?? null, when: p.created_time, source: "facebook" });
  }
  return out;
}

// ── Publishing ──

async function waitForContainer(id: string, token: string) {
  for (let i = 0; i < 10; i++) {
    const s = await graph<{ status_code?: string }>(id, token, { params: { fields: "status_code" } });
    if (!s.status_code || s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error("Instagram couldn't process the image.");
    await new Promise((r) => setTimeout(r, 1500));
  }
}

export async function publish(input: { kind: "post" | "story"; imageUrl: string; caption: string; platforms: ("facebook" | "instagram")[] }) {
  const s = await need();
  const results: { platform: "facebook" | "instagram"; id: string; url: string | null }[] = [];
  const errors: string[] = [];

  if (input.platforms.includes("instagram")) {
    try {
      if (!s.igUserId) throw new Error("No Instagram business account is linked to the Facebook Page.");
      const token = s.pageToken ?? s.userToken;
      const container = await graph<{ id: string }>(`${s.igUserId}/media`, token, {
        method: "POST",
        params: input.kind === "story" ? { image_url: input.imageUrl, media_type: "STORIES" } : { image_url: input.imageUrl, caption: input.caption },
      });
      await waitForContainer(container.id, token);
      const done = await graph<{ id: string }>(`${s.igUserId}/media_publish`, token, { method: "POST", params: { creation_id: container.id } });
      const info = await graph<{ permalink?: string }>(done.id, token, { params: { fields: "permalink" } }).catch(() => ({ permalink: undefined }));
      results.push({ platform: "instagram", id: done.id, url: info.permalink ?? null });
    } catch (e) {
      errors.push(`Instagram: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (input.platforms.includes("facebook")) {
    try {
      if (!s.pageId || !s.pageToken) throw new Error("No Facebook Page chosen. Connect Meta again and pick your Page.");
      if (input.kind === "story") {
        const photo = await graph<{ id: string }>(`${s.pageId}/photos`, s.pageToken, { method: "POST", params: { url: input.imageUrl, published: "false" } });
        const story = await graph<{ post_id?: string; success?: boolean }>(`${s.pageId}/photo_stories`, s.pageToken, { method: "POST", params: { photo_id: photo.id } });
        results.push({ platform: "facebook", id: story.post_id ?? photo.id, url: null });
      } else {
        const post = await graph<{ id: string; post_id?: string }>(`${s.pageId}/photos`, s.pageToken, {
          method: "POST",
          params: { url: input.imageUrl, caption: input.caption },
        });
        const id = post.post_id ?? post.id;
        results.push({ platform: "facebook", id, url: `https://www.facebook.com/${id}` });
      }
    } catch (e) {
      errors.push(`Facebook: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { results, errors };
}
