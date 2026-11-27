"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Cell, Competitor, MarketRow, OtherPrice } from "@/lib/market";
import { FEED_MAX_PAGES, FEED_PAGE_SIZE, feedToItems, feedUrl, type CompetitorItem, type FeedProduct } from "@/lib/market-match";
import { IconExternal, IconSearch } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, Modal, money, PageHeader, Skeleton, Spinner, Thumb, timeAgo, useApi, useToast } from "@/components/ui";

type MarketData = {
  syncedAt: string | null;
  settings: { competitors: Competitor[]; tolerancePct: number };
  sources: Record<string, { ok: boolean; error: string | null; syncedAt: string; count: number } | null>;
  unmappedBundles: number;
  rows: MarketRow[];
};

type Filter = "all" | "highest" | "lowest" | "same" | "none";
type Tone = "same" | "higher" | "lower";

const field = "h-11 w-full rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon";
const norm = (s: string) => s.toLowerCase();
const DAY_MS = 86_400_000;
const UPLOAD_PART = 2000;

/** A competitor's price against ours: within the range = same; cheaper than us = red; dearer = green. */
function toneOf(theirs: number, ours: number, tolerancePct: number): Tone {
  const diff = (theirs - ours) / ours;
  if (Math.abs(diff) <= tolerancePct / 100) return "same";
  return diff < 0 ? "higher" : "lower";
}

const toneText: Record<Tone, string> = { same: "text-fg", higher: "text-pink", lower: "text-green" };

/** Every competitor price we have for a row (columns and "Others"). */
function marketPrices(row: MarketRow) {
  return [...Object.values(row.cells).map((c) => c.price), ...row.others.map((o) => o.price)].filter((p): p is number => p != null && p > 0);
}

/** Where our price sits: red = we're the most expensive, green = the cheapest, white = in the range. */
function ourPosition(row: MarketRow, tolerancePct: number): Tone | null {
  const prices = marketPrices(row);
  if (!prices.length || !row.price) return null;
  if (toneOf(Math.max(...prices), row.price, tolerancePct) === "higher") return "higher";
  if (toneOf(Math.min(...prices), row.price, tolerancePct) === "lower") return "lower";
  return "same";
}

// ---------------------------------------------------------------------------
// Reading competitors in the browser (Shopify lets a shopper's browser read its feed; most servers get blocked)
// ---------------------------------------------------------------------------

async function readCatalogInBrowser(siteUrl: string): Promise<CompetitorItem[]> {
  const base = new URL(siteUrl).origin;
  const items: CompetitorItem[] = [];
  for (let page = 1; page <= FEED_MAX_PAGES; page++) {
    const res = await fetch(feedUrl(base, page), { cache: "no-store" });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    const data = (await res.json()) as { products?: FeedProduct[] };
    if (!data.products) throw new Error("has no public product feed");
    items.push(...feedToItems(base, data.products));
    if (data.products.length < FEED_PAGE_SIZE) break;
  }
  return items;
}

async function runSync(competitors: Competitor[], onStep: (text: string) => void) {
  const shopify = competitors.filter((c) => c.kind === "shopify");
  const readByBrowser: string[] = [];
  const browserErrors: Record<string, string> = {};
  let done = 0;
  onStep(`Reading ${shopify.length} competitor sites…`);
  await Promise.all(
    shopify.map(async (c) => {
      try {
        const items = await readCatalogInBrowser(c.url);
        // In parts: Netlify caps one upload at 6 MB and a big catalog (Cafelax) is ~4 MB.
        const batch = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        for (let i = 0, part = 0; i < items.length; i += UPLOAD_PART, part++) {
          await api("/api/market/sync", { json: { competitorId: c.id, items: items.slice(i, i + UPLOAD_PART), batch, part } });
        }
        readByBrowser.push(c.id);
      } catch (e) {
        browserErrors[c.id] = e instanceof Error ? e.message : String(e);
      } finally {
        onStep(`Read ${++done} of ${shopify.length} sites…`);
      }
    }),
  );
  onStep("Refreshing Amazon, noon and saved links…");
  return api<{ result: { failed: string[]; linksRefreshed: number; linksFailed: number }; market: MarketData }>("/api/market/sync", {
    json: { finish: true, readByBrowser, browserErrors },
  });
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function MarketPage() {
  const { data, error, loading, reload, setData } = useApi<MarketData>("/api/market");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showDrafts, setShowDrafts] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ row: MarketRow; competitor: Competitor } | null>(null);
  const [editingOthers, setEditingOthers] = useState<MarketRow | null>(null);
  const [editingCompetitors, setEditingCompetitors] = useState(false);
  const toast = useToast();
  const autoSynced = useRef(false);

  const competitors = useMemo(() => data?.settings.competitors ?? [], [data]);
  const tol = data?.settings.tolerancePct ?? 5;

  const sync = useCallback(async () => {
    if (!data || syncing) return;
    setSyncing("Starting…");
    try {
      const { result, market } = await runSync(data.settings.competitors, setSyncing);
      setData(market);
      setFailed(result.failed);
      const links = result.linksFailed ? ` · ${result.linksFailed} link price${result.linksFailed === 1 ? "" : "s"} couldn't be read` : "";
      toast.show(result.failed.length ? `Synced, but ${result.failed.length} site${result.failed.length === 1 ? "" : "s"} failed${links}` : `Prices synced${links}`, result.failed.length ? "err" : "ok");
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setSyncing(null);
    }
  }, [data, syncing, setData, toast]);

  // Daily: the first visit after a day without a sync reads everything again (the nightly job also tries).
  useEffect(() => {
    if (!data || autoSynced.current) return;
    autoSynced.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one automatic sync when the prices are a day old
    if (!data.syncedAt || Date.now() - Date.parse(data.syncedAt) > DAY_MS) void sync();
  }, [data, sync]);

  const rows = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean);
    return (data?.rows ?? []).filter((r) => {
      if (!showDrafts && r.status !== "ACTIVE") return false;
      if (words.length && !words.every((w) => norm(`${r.name} ${r.sku ?? ""} ${r.vendor}`).includes(w))) return false;
      const pos = ourPosition(r, tol);
      switch (filter) {
        case "highest":
          return pos === "higher";
        case "lowest":
          return pos === "lower";
        case "same":
          return pos === "same";
        case "none":
          return pos === null;
        default:
          return true;
      }
    });
  }, [data, query, filter, showDrafts, tol]);

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "highest", label: "We're highest" },
    { id: "lowest", label: "We're lowest" },
    { id: "same", label: "Same range" },
    { id: "none", label: "Not found elsewhere" },
  ];

  const saved = async (message: string) => {
    toast.show(message);
    await reload();
  };

  const sourceErrors = competitors.filter((c) => data?.sources[c.id] && !data.sources[c.id]!.ok);

  return (
    <>
      <PageHeader
        title="Market price"
        subtitle={
          data ? (
            <>
              {rows.length} products · {syncing ?? (data.syncedAt ? `synced ${timeAgo(data.syncedAt)}` : "never synced")}
            </>
          ) : (
            "Loading…"
          )
        }
      >
        <Button variant="secondary" size="sm" onClick={() => setEditingCompetitors(true)} disabled={!data}>
          Competitors
        </Button>
        <Button variant="primary" size="sm" onClick={sync} loading={Boolean(syncing)} disabled={!data}>
          {syncing ? "Syncing" : "Sync prices"}
        </Button>
      </PageHeader>

      {error && <ErrorBox message={error} onRetry={reload} />}
      {(failed.length > 0 || sourceErrors.length > 0) && !syncing && (
        <div className="mb-3">
          <ErrorBox
            message={`Couldn't refresh ${(failed.length ? failed : sourceErrors.map((c) => `${c.name}: ${data!.sources[c.id]!.error}`)).join(" · ")}. Their last prices are still shown.`}
          />
        </div>
      )}

      {data && (
        <p className="mb-3 text-xs text-fg-muted">
          Prices within {tol}% of ours are <span className="font-semibold text-fg">white</span>. Our price is{" "}
          <span className="font-semibold text-pink">red</span> when Cupcairo is the most expensive and{" "}
          <span className="font-semibold text-green">green</span> when it’s the cheapest. A competitor’s price is red when it’s cheaper than ours. Tap any
          price to fix the match or type a price.
          {data.unmappedBundles > 0 && (
            <>
              {" "}
              {data.unmappedBundles} bundle{data.unmappedBundles === 1 ? " has" : "s have"} no recipe, so {data.unmappedBundles === 1 ? "its price isn't" : "their prices aren't"} shown
              under a product.{" "}
              <a href="/bundles" className="font-medium text-neon underline">
                Set up bundles
              </a>
            </>
          )}
        </p>
      )}

      <div className="mb-3 flex items-center gap-2 rounded-xl bg-surface-2 px-3 ring-1 ring-inset ring-line-strong focus-within:ring-2 focus-within:ring-neon">
        <IconSearch className="size-4 text-fg-subtle" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, SKU, brand…" className="h-11 w-full bg-transparent text-sm outline-none" />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {filters.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ${filter === f.id ? "bg-neon text-neon-ink ring-neon glow-neon" : "bg-surface text-fg-muted ring-line"}`}
          >
            {f.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-fg-muted">
          <input type="checkbox" checked={showDrafts} onChange={(e) => setShowDrafts(e.target.checked)} className="accent-[#c5ff3c]" />
          Show drafts
        </label>
      </div>

      {!data && loading && <Skeleton rows={6} />}
      {data && rows.length === 0 && <Empty title="No products match" />}

      {data && rows.length > 0 && (
        <>
          {/* Phone: cards */}
          <div className="space-y-2 md:hidden">
            {rows.map((r) => (
              <Card key={r.variantId} className="p-3">
                <div className="flex gap-3">
                  <Thumb src={r.image} />
                  <div className="min-w-0 flex-1">
                    <a href={r.adminUrl} target="_blank" rel="noreferrer" className="text-sm font-medium leading-snug">
                      <bdi>{r.name}</bdi>
                    </a>
                    <OurPrice row={r} tol={tol} />
                  </div>
                </div>
                <div className="mt-2.5 divide-y divide-line rounded-xl bg-surface-2">
                  {competitors.map((c) => (
                    <button key={c.id} onClick={() => setEditing({ row: r, competitor: c })} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
                      <span className="flex-1 text-fg-muted">{c.name}</span>
                      <PriceText cell={r.cells[c.id]} ours={r.price} tol={tol} />
                    </button>
                  ))}
                  <button onClick={() => setEditingOthers(r)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
                    <span className="flex-1 text-fg-muted">Others</span>
                    <OthersText others={r.others} ours={r.price} tol={tol} />
                  </button>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop: table */}
          <Card className="hidden overflow-hidden md:block">
            <div className="max-h-[calc(100dvh-14rem)] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-20 bg-surface-2 text-left text-xs uppercase tracking-wide text-fg-muted">
                  <tr>
                    <th className="sticky left-0 z-10 min-w-72 bg-surface-2 px-4 py-2.5 font-medium">Product</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-neon">Cupcairo</th>
                    {competitors.map((c) => (
                      <th key={c.id} className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                        <a href={c.url} target="_blank" rel="noreferrer" className="hover:underline">
                          {c.name}
                        </a>
                      </th>
                    ))}
                    <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Others</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((r) => (
                    <tr key={r.variantId} className="group hover:bg-surface-2/60">
                      <td className="sticky left-0 z-10 bg-surface px-4 py-2 group-hover:bg-surface-2">
                        <div className="flex items-center gap-3">
                          <Thumb src={r.image} />
                          <div className="min-w-0">
                            <a href={r.adminUrl} target="_blank" rel="noreferrer" className="line-clamp-2 font-medium hover:underline">
                              <bdi>{r.name}</bdi>
                            </a>
                            <div className="flex gap-2 text-xs text-fg-muted">
                              <span>{r.sku ?? "no SKU"}</span>
                              {r.status !== "ACTIVE" && <Badge tone="stone">{r.status.toLowerCase()}</Badge>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right align-middle">
                        <OurPrice row={r} tol={tol} alignRight />
                      </td>
                      {competitors.map((c) => (
                        <td key={c.id} className="px-1 py-1 text-right">
                          <button
                            onClick={() => setEditing({ row: r, competitor: c })}
                            className="w-full rounded-lg px-2 py-1.5 text-right hover:bg-surface-3"
                            title={r.cells[c.id].title ?? (r.cells[c.id].source === "none" ? "Marked as not sold there" : "Not found. Tap to add.")}
                          >
                            <PriceText cell={r.cells[c.id]} ours={r.price} tol={tol} />
                          </button>
                        </td>
                      ))}
                      <td className="px-1 py-1 pr-3 text-right">
                        <button onClick={() => setEditingOthers(r)} className="w-full rounded-lg px-2 py-1.5 text-right hover:bg-surface-3">
                          <OthersText others={r.others} ours={r.price} tol={tol} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {editing && (
        <CellEditor
          row={editing.row}
          competitor={editing.competitor}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            await saved(msg);
          }}
        />
      )}
      {editingOthers && (
        <OthersEditor
          row={editingOthers}
          onClose={() => setEditingOthers(null)}
          onSaved={async () => {
            setEditingOthers(null);
            await saved("Other prices saved");
          }}
        />
      )}
      {editingCompetitors && data && (
        <CompetitorsEditor
          settings={data.settings}
          onClose={() => setEditingCompetitors(false)}
          onSaved={async () => {
            setEditingCompetitors(false);
            await saved("Competitors saved. Sync to read any new site.");
          }}
        />
      )}
      {toast.node}
    </>
  );
}

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

function OurPrice({ row, tol, alignRight }: { row: MarketRow; tol: number; alignRight?: boolean }) {
  const pos = ourPosition(row, tol);
  return (
    <div className={alignRight ? "text-right" : ""}>
      <div className={`whitespace-nowrap font-semibold tabular-nums ${pos ? toneText[pos] : "text-fg"}`}>{money(row.price)}</div>
      {row.bundles.map((b) => (
        <div key={`${b.count}-${b.price}`} className="whitespace-nowrap text-xs text-fg-muted tabular-nums" title={b.name}>
          Bundle of {b.count}: <span className="text-fg">{money(b.price)}</span> <span className="text-fg-subtle">({money(b.perUnit)} each)</span>
        </div>
      ))}
    </div>
  );
}

function PriceText({ cell, ours, tol }: { cell: Cell; ours: number; tol: number }) {
  if (cell.source === "none") return <span className="text-xs text-fg-subtle">not sold</span>;
  if (cell.price == null) return <span className={cell.error ? "text-xs text-amber" : "text-fg-subtle"}>{cell.error ? "fix" : "—"}</span>;
  const tone = toneOf(cell.price, ours, tol);
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={`whitespace-nowrap font-medium tabular-nums ${toneText[tone]} ${cell.available === false ? "opacity-60" : ""}`}>{money(cell.price)}</span>
      <span className="whitespace-nowrap text-[10px] text-fg-subtle">
        {cell.available === false ? "sold out" : cell.source === "manual" ? (cell.error ? "price not refreshed" : "typed in") : cell.source === "pin" ? "picked" : ""}
        {cell.compareAt ? <span className="ml-1 line-through">{money(cell.compareAt)}</span> : null}
      </span>
    </span>
  );
}

function OthersText({ others, ours, tol }: { others: OtherPrice[]; ours: number; tol: number }) {
  if (!others.length) return <span className="text-xs text-fg-subtle">+ add</span>;
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      {others.map((o) => (
        <span key={o.id} className="whitespace-nowrap text-xs tabular-nums">
          <span className="text-fg-muted">{o.name}</span> <span className={`font-medium ${toneText[toneOf(o.price, ours, tol)]}`}>{money(o.price)}</span>
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Editors
// ---------------------------------------------------------------------------

function searchLinkFor(c: Competitor, name: string) {
  const q = encodeURIComponent(name.replace(/\s+[-–|].*$/, "").slice(0, 80));
  if (/amazon\./i.test(c.url)) return `https://www.amazon.eg/s?k=${q}`;
  if (/noon\.com/i.test(c.url)) return `https://www.noon.com/egypt-en/search/?q=${q}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`site:${new URL(c.url).hostname} ${name}`)}`;
}

function CellEditor({ row, competitor, onClose, onSaved }: { row: MarketRow; competitor: Competitor; onClose: () => void; onSaved: (msg: string) => Promise<void> }) {
  const cell = row.cells[competitor.id];
  const auto = competitor.kind === "shopify";
  const [query, setQuery] = useState(row.name.replace(/\s+[-–]\s+(Nespresso Compatible|Best.*)$/i, ""));
  const [results, setResults] = useState<CompetitorItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [price, setPrice] = useState(cell.source === "manual" && cell.price != null ? String(cell.price) : "");
  const [url, setUrl] = useState(cell.source === "manual" ? (cell.url ?? "") : "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(async (q: string) => {
    setSearching(true);
    try {
      const res = await api<{ items: CompetitorItem[] }>(`/api/market/search?competitor=${encodeURIComponent(competitor.id)}&q=${encodeURIComponent(q)}`);
      setResults(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSearching(false);
    }
  }, [competitor.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first search with the product's name
    if (auto) void search(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open
  }, []);

  const save = async (label: string, link: unknown, message: string) => {
    setBusy(label);
    setError(null);
    try {
      const res = await api<{ warning: string | null }>("/api/market/link", { json: { variantId: row.variantId, competitorId: competitor.id, link } });
      await onSaved(res.warning ?? message);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  return (
    <Modal
      title={`${competitor.name} price`}
      onClose={onClose}
      footer={
        <>
          {cell.source !== "missing" && cell.source !== "auto" && (
            <Button variant="ghost" onClick={() => save("reset", { type: "auto" }, "Back to automatic")} loading={busy === "reset"}>
              {auto ? "Match automatically" : "Remove"}
            </Button>
          )}
          {cell.source !== "none" && (
            <Button variant="secondary" onClick={() => save("none", { type: "none" }, `Marked as not sold at ${competitor.name}`)} loading={busy === "none"}>
              Not sold there
            </Button>
          )}
        </>
      }
    >
      <div className="mb-4 flex items-center gap-3">
        <Thumb src={row.image} />
        <div className="min-w-0">
          <div className="text-sm font-medium leading-snug">
            <bdi>{row.name}</bdi>
          </div>
          <div className="text-xs text-fg-muted">Ours: {money(row.price)}</div>
        </div>
      </div>

      {error && (
        <div className="mb-3">
          <ErrorBox message={error} />
        </div>
      )}

      {cell.price != null && (
        <div className="mb-4 rounded-xl bg-surface-2 p-3 text-sm">
          <div className="text-xs uppercase tracking-wide text-fg-muted">
            Now showing · {cell.source === "auto" ? "matched by name" : cell.source === "pin" ? "picked by hand" : "typed in"}
          </div>
          <div className="mt-1 flex items-start gap-2">
            <span className="flex-1">
              <bdi>{cell.title ?? cell.url ?? "Typed price"}</bdi>
            </span>
            <span className="font-semibold tabular-nums">{money(cell.price)}</span>
          </div>
          {cell.url && (
            <a href={cell.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-neon hover:underline">
              Open on {competitor.name} <IconExternal className="size-3.5" />
            </a>
          )}
          {cell.error && <div className="mt-1 text-xs text-amber">{cell.error}</div>}
        </div>
      )}
      {cell.price == null && cell.error && <div className="mb-4 text-sm text-amber">{cell.error}</div>}

      {auto && (
        <section className="mb-5">
          <h3 className="mb-2 text-sm font-semibold">Pick the same product on {competitor.name}</h3>
          <p className="-mt-1 mb-2 text-xs text-fg-muted">Tap a listing to use its price.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void search(query);
            }}
            className="mb-2 flex items-center gap-2 rounded-xl bg-surface-2 px-3 ring-1 ring-inset ring-line-strong focus-within:ring-2 focus-within:ring-neon"
          >
            <IconSearch className="size-4 text-fg-subtle" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${competitor.name}…`} className="h-11 w-full bg-transparent text-sm outline-none" />
            {searching && <Spinner className="size-4" />}
          </form>
          {results && results.length === 0 && <p className="text-sm text-fg-muted">Nothing found. Try fewer words, or sync first.</p>}
          <div className="space-y-1">
            {results?.map((item) => (
              <div key={item.key} className="flex items-center gap-1 rounded-xl hover:bg-surface-2">
                <button
                  onClick={() => save(item.key, { type: "pin", key: item.key }, "Match saved")}
                  disabled={Boolean(busy)}
                  title={`Use this listing as ${competitor.name}'s price for our product`}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm disabled:cursor-wait"
                >
                  <span className="min-w-0 flex-1">
                    <bdi>{item.title}</bdi>
                    {!item.available && <span className="ml-1 text-xs text-fg-subtle">(sold out)</span>}
                  </span>
                  {busy === item.key ? <Spinner className="size-4" /> : <span className="font-medium tabular-nums">{money(item.price)}</span>}
                </button>
                <a href={item.url} target="_blank" rel="noreferrer" className="p-2 text-fg-muted hover:text-fg" aria-label="Open listing">
                  <IconExternal className="size-4" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 className="mb-1 text-sm font-semibold">{auto ? "Or type the price" : `Link to the product on ${competitor.name}`}</h3>
        <p className="mb-2 text-xs text-fg-muted">
          {auto
            ? "Use this if their site lists it differently."
            : "Paste the product's link. Sync tries to read its price every day; if it can't, the price you type stays."}{" "}
          <a href={searchLinkFor(competitor, row.name)} target="_blank" rel="noreferrer" className="text-neon hover:underline">
            Search {competitor.name}
          </a>
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save("manual", { type: "manual", price: price ? Number(price) : null, url: url || null }, "Price saved");
          }}
          className="space-y-2"
        >
          <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" inputMode="url" placeholder="https://…" className={field} aria-label="Product link" />
          <div className="flex gap-2">
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder={auto ? "Price in EGP" : "Price in EGP (blank = read from the link)"}
              className={field}
              aria-label="Price in EGP"
            />
            <Button type="submit" variant="primary" className="h-11 shrink-0" loading={busy === "manual"} disabled={!price && !url}>
              Save
            </Button>
          </div>
        </form>
      </section>
    </Modal>
  );
}

function OthersEditor({ row, onClose, onSaved }: { row: MarketRow; onClose: () => void; onSaved: () => Promise<void> }) {
  const [entries, setEntries] = useState(row.others.map((o) => ({ id: o.id, name: o.name, price: String(o.price), url: o.url ?? "" })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (i: number, patch: Partial<(typeof entries)[number]>) => setEntries((list) => list.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/market/others", {
        json: { variantId: row.variantId, entries: entries.filter((e) => e.name.trim() || e.price).map((e) => ({ id: e.id || undefined, name: e.name, price: Number(e.price), url: e.url || null })) },
      });
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Other shops"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-fg-muted">
        Prices for <bdi className="text-fg">{row.name}</bdi> at shops that don’t have their own column. Ours: {money(row.price)}.
      </p>
      {error && (
        <div className="mb-3">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="space-y-3">
        {entries.map((e, i) => (
          <div key={e.id || i} className="space-y-2 rounded-xl bg-surface-2 p-3">
            <div className="flex gap-2">
              <input value={e.name} onChange={(ev) => update(i, { name: ev.target.value })} placeholder="Shop name" className={field} aria-label="Shop name" />
              <input
                value={e.price}
                onChange={(ev) => update(i, { price: ev.target.value })}
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="EGP"
                className={`${field} w-32 shrink-0`}
                aria-label="Price in EGP"
              />
            </div>
            <div className="flex gap-2">
              <input value={e.url} onChange={(ev) => update(i, { url: ev.target.value })} type="url" placeholder="Link (optional)" className={field} aria-label="Link" />
              <Button variant="danger" className="h-11 shrink-0" onClick={() => setEntries((list) => list.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Button variant="secondary" className="mt-3" onClick={() => setEntries((list) => [...list, { id: "", name: "", price: "", url: "" }])}>
        + Add a shop
      </Button>
    </Modal>
  );
}

function CompetitorsEditor({ settings, onClose, onSaved }: { settings: MarketData["settings"]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [list, setList] = useState(settings.competitors.map((c) => ({ ...c })));
  const [tolerance, setTolerance] = useState(String(settings.tolerancePct));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (i: number, patch: Partial<Competitor>) => setList((l) => l.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/market/settings", {
        json: { tolerancePct: Number(tolerance), competitors: list.filter((c) => c.name.trim() || c.url.trim()).map((c) => ({ id: c.id || undefined, name: c.name, url: c.url })) },
      });
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Competitors"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-fg-muted">
        Each competitor is a column. Shopify sites are read in full on every sync and matched by name. Other sites (like Amazon and noon) get a link and price
        per product.
      </p>
      {error && (
        <div className="mb-3">
          <ErrorBox message={error} />
        </div>
      )}
      <div className="space-y-3">
        {list.map((c, i) => (
          <div key={c.id || `new-${i}`} className="space-y-2 rounded-xl bg-surface-2 p-3">
            <div className="flex items-center gap-2">
              <input value={c.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="Name" className={field} aria-label="Competitor name" />
              {c.id && <Badge tone={c.kind === "shopify" ? "green" : "stone"}>{c.kind === "shopify" ? "auto" : "links"}</Badge>}
            </div>
            <div className="flex gap-2">
              <input value={c.url} onChange={(e) => update(i, { url: e.target.value })} type="url" placeholder="https://their-site.com" className={field} aria-label="Website" />
              <Button variant="danger" className="h-11 shrink-0" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Button variant="secondary" className="mt-3" onClick={() => setList((l) => [...l, { id: "", name: "", url: "", kind: "link" }])}>
        + Add a competitor
      </Button>
      <label className="mt-5 block text-sm">
        <span className="mb-1 block font-medium">Same price range (±%)</span>
        <span className="mb-2 block text-xs text-fg-muted">Prices this close to ours count as the same and show in white.</span>
        <input value={tolerance} onChange={(e) => setTolerance(e.target.value)} type="number" min="0" max="50" step="1" inputMode="numeric" className={`${field} w-28`} />
      </label>
    </Modal>
  );
}
