"use client";

import { useEffect, useMemo, useState } from "react";
import type { Recommendation } from "@/lib/recommendations";
import { IconExternal, IconSearch } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, money, PageHeader, Skeleton, Thumb, timeAgo } from "@/components/ui";

type Page = {
  total: number;
  countsByShops: { minShops: number; count: number }[];
  items: Recommendation[];
  offset: number;
  syncedAt: string | null;
};

const PAGE = 60;

export default function RecommendationsPage() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [minShops, setMinShops] = useState(2);
  const [inStock, setInStock] = useState(true);
  const [data, setData] = useState<Page | null>(null);
  const [items, setItems] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const params = useMemo(() => `q=${encodeURIComponent(debounced)}&minShops=${minShops}&inStock=${inStock ? 1 : 0}&limit=${PAGE}`, [debounced, minShops, inStock]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    setLoading(true);
    setError(null);
    api<Page>(`/api/recommendations?${params}`)
      .then((page) => {
        if (cancelled) return;
        setData(page);
        setItems(page.items);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [params, reloadKey]);

  const loadMore = async () => {
    setMore(true);
    try {
      const page = await api<Page>(`/api/recommendations?${params}&offset=${items.length}`);
      setItems((list) => [...list, ...page.items]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setMore(false);
    }
  };

  const chips = data?.countsByShops.filter((c) => c.count > 0) ?? [];

  return (
    <>
      <PageHeader
        title="Recommendations"
        subtitle={
          data
            ? `${data.total.toLocaleString("en")} products competitors sell that Cupcairo doesn't · ${data.syncedAt ? `prices synced ${timeAgo(data.syncedAt)}` : "never synced"}`
            : "Loading…"
        }
        onRefresh={() => setReloadKey((k) => k + 1)}
        loading={loading}
      />
      {error && <ErrorBox message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      <p className="mb-3 text-xs text-fg-muted">
        Products sold by more shops come first, then the cheapest. The lowest price is in <span className="font-semibold text-green">green</span>. Prices are
        updated when you sync on the{" "}
        <a href="/market" className="font-medium text-neon underline">
          Market price
        </a>{" "}
        page.
      </p>

      <div className="mb-3 flex items-center gap-2 rounded-xl bg-surface-2 px-3 ring-1 ring-inset ring-line-strong focus-within:ring-2 focus-within:ring-neon">
        <IconSearch className="size-4 text-fg-subtle" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or brand…" className="h-11 w-full bg-transparent text-sm outline-none" />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {chips.map((c) => (
          <button
            key={c.minShops}
            onClick={() => setMinShops(c.minShops)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ${minShops === c.minShops ? "bg-neon text-neon-ink ring-neon glow-neon" : "bg-surface text-fg-muted ring-line"}`}
          >
            {c.minShops === 1 ? "All" : `At ${c.minShops}+ shops`} · {c.count.toLocaleString("en")}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-fg-muted">
          <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} className="accent-[#c5ff3c]" />
          In stock only
        </label>
      </div>

      {!data && loading && <Skeleton rows={6} />}
      {data && !loading && items.length === 0 && (
        <Empty title="Nothing to recommend">{data.syncedAt ? "Try fewer words or fewer shops." : "Sync prices on the Market price page first."}</Empty>
      )}

      {items.length > 0 && (
        <>
          {/* Phone: cards */}
          <div className={`space-y-2 md:hidden ${loading ? "opacity-60" : ""}`}>
            {items.map((r) => (
              <Card key={r.id} className="p-3">
                <div className="flex gap-3">
                  <Thumb src={r.image} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium leading-snug">
                      <bdi>{r.title}</bdi>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-fg-muted">
                      <span>{r.vendor}</span>
                      <Badge tone="accent">{r.shops === 1 ? "1 shop" : `${r.shops} shops`}</Badge>
                    </div>
                  </div>
                </div>
                <Offers r={r} />
              </Card>
            ))}
          </div>

          {/* Desktop: table */}
          <Card className={`hidden overflow-hidden md:block ${loading ? "opacity-60" : ""}`}>
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs uppercase tracking-wide text-fg-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Product</th>
                  <th className="px-3 py-2.5 text-right font-medium">Shops</th>
                  <th className="px-3 py-2.5 text-right font-medium">Lowest price</th>
                  <th className="px-4 py-2.5 font-medium">All prices</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((r) => {
                  const best = r.offers[0];
                  return (
                    <tr key={r.id} className="align-top hover:bg-surface-2/60">
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-3">
                          <Thumb src={r.image} />
                          <div className="min-w-0">
                            <div className="font-medium">
                              <bdi>{r.title}</bdi>
                            </div>
                            <div className="text-xs text-fg-muted">{r.vendor}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.shops}</td>
                      <td className="px-3 py-2 text-right">
                        <div className="whitespace-nowrap font-semibold tabular-nums text-green">{money(r.lowest)}</div>
                        <a href={best.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-fg-muted hover:text-fg hover:underline">
                          {best.competitor} <IconExternal className="size-3" />
                        </a>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {r.offers.slice(1).map((o) => (
                            <a key={o.competitorId + o.url} href={o.url} target="_blank" rel="noreferrer" title={o.title} className="whitespace-nowrap text-xs hover:underline">
                              <span className="text-fg-muted">{o.competitor}</span>{" "}
                              <span className={`tabular-nums ${o.available ? "text-fg" : "text-fg-subtle line-through"}`}>{money(o.price)}</span>
                            </a>
                          ))}
                          {r.offers.length === 1 && <span className="text-xs text-fg-subtle">Only at {best.competitor}</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          {data && items.length < data.total && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" onClick={loadMore} loading={more}>
                Show more ({(data.total - items.length).toLocaleString("en")} left)
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Offers({ r }: { r: Recommendation }) {
  return (
    <div className="mt-2.5 divide-y divide-line rounded-xl bg-surface-2">
      {r.offers.map((o, i) => (
        <a key={o.competitorId + o.url} href={o.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-3 py-2 text-sm">
          <span className="flex-1 text-fg-muted">{o.competitor}</span>
          <span className={`tabular-nums ${i === 0 ? "font-semibold text-green" : o.available ? "text-fg" : "text-fg-subtle line-through"}`}>{money(o.price)}</span>
          <IconExternal className="size-3.5 text-fg-subtle" />
        </a>
      ))}
    </div>
  );
}
