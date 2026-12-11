"use client";

import { useMemo, useState } from "react";
import type { AccountingReport, AccountingSettings, OrderProfit } from "@/lib/accounting";
import { IconChevronDown, IconExternal, IconPlus, IconSettings, IconTrash } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, Modal, money, PageHeader, Skeleton, todayInCairo, useApi, useToast } from "@/components/ui";

const field = "h-11 w-full rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const prevMonth = (d: string) => {
  const end = addDays(monthStart(d), -1);
  return { from: monthStart(end), to: end };
};

type Range = { from: string; to: string };
const PRESETS: { label: string; range: (today: string) => Range }[] = [
  { label: "This month", range: (t) => ({ from: monthStart(t), to: t }) },
  { label: "Last month", range: (t) => prevMonth(t) },
  { label: "Last 30 days", range: (t) => ({ from: addDays(t, -29), to: t }) },
  { label: "Last 7 days", range: (t) => ({ from: addDays(t, -6), to: t }) },
];

type Tab = "profit" | "settlements" | "entries";

export default function AccountingPage() {
  const today = todayInCairo();
  const [range, setRange] = useState<Range>(PRESETS[0].range(today));
  const [tab, setTab] = useState<Tab>("profit");
  const { data, error, loading, reload } = useApi<AccountingReport>(`/api/accounting?from=${range.from}&to=${range.to}`);
  const [modal, setModal] = useState<null | "expense" | "payment" | "transfer" | "settings">(null);
  const toast = useToast();

  async function post(json: unknown, ok: string) {
    await api("/api/accounting", { json });
    toast.show(ok);
    await reload();
  }

  return (
    <div>
      <PageHeader title="Accounting" subtitle="Profit per order and who owes whom" onRefresh={reload} loading={loading}>
        <Button size="sm" variant="secondary" onClick={() => setModal("settings")} aria-label="Costs and delivery settings">
          <IconSettings className="size-4" />
          <span className="hidden sm:inline">Costs</span>
        </Button>
      </PageHeader>

      <div className="mb-4 flex gap-1 rounded-xl bg-surface-2 p-1 text-sm" role="tablist">
        {(
          [
            ["profit", "Profit"],
            ["settlements", "Settlements"],
            ["entries", "Entries"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`h-9 flex-1 rounded-lg font-medium transition ${tab === k ? "bg-surface-3 text-fg shadow" : "text-fg-muted hover:text-fg"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "profit" && <RangePicker range={range} today={today} onChange={setRange} />}

      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && !error && <Skeleton rows={4} />}

      {data && tab === "profit" && <ProfitView data={data} />}
      {data && tab === "settlements" && (
        <SettlementsView
          data={data}
          onAdd={setModal}
          onDeliverer={(orderId, tag, name) => post({ action: "deliverer", orderId, tag }, `Tagged ${name}`)}
        />
      )}
      {data && tab === "entries" && <EntriesView data={data} onAdd={setModal} onDelete={(kind, id) => post({ action: "delete", kind, id }, "Deleted")} />}

      {data && modal === "expense" && <ExpenseModal data={data} onClose={() => setModal(null)} onSave={(entry) => post({ action: "expense", entry }, "Expense saved")} />}
      {data && modal === "payment" && <PaymentModal data={data} onClose={() => setModal(null)} onSave={(entry) => post({ action: "payment", entry }, "Payment saved")} />}
      {data && modal === "transfer" && <TransferModal data={data} onClose={() => setModal(null)} onSave={(entry) => post({ action: "transfer", entry }, "Transfer saved")} />}
      {data && modal === "settings" && (
        <SettingsModal settings={data.settings} parties={data.parties} onClose={() => setModal(null)} onSave={(settings) => post({ action: "settings", settings }, "Saved")} />
      )}
      {toast.node}
    </div>
  );
}

// ---------- range ----------

function RangePicker({ range, today, onChange }: { range: Range; today: string; onChange: (r: Range) => void }) {
  const active = PRESETS.find((p) => {
    const r = p.range(today);
    return r.from === range.from && r.to === range.to;
  });
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {PRESETS.map((p) => (
        <button
          key={p.label}
          onClick={() => onChange(p.range(today))}
          className={`h-8 rounded-full px-3 text-xs font-medium ring-1 ring-inset transition ${active === p ? "bg-neon/10 text-neon ring-neon/50" : "text-fg-muted ring-line-strong hover:bg-surface-2"}`}
        >
          {p.label}
        </button>
      ))}
      <div className="flex items-center gap-1.5 text-xs text-fg-muted">
        <input type="date" aria-label="From" value={range.from} max={range.to} onChange={(e) => e.target.value && onChange({ ...range, from: e.target.value })} className="h-8 rounded-lg bg-surface-2 px-2 text-fg ring-1 ring-inset ring-line-strong" />
        to
        <input type="date" aria-label="To" value={range.to} min={range.from} max={today} onChange={(e) => e.target.value && onChange({ ...range, to: e.target.value })} className="h-8 rounded-lg bg-surface-2 px-2 text-fg ring-1 ring-inset ring-line-strong" />
      </div>
    </div>
  );
}

// ---------- profit ----------

function Line({ label, value, sub, strong, minus }: { label: React.ReactNode; value: number; sub?: React.ReactNode; strong?: boolean; minus?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? "font-semibold" : ""}`}>
      <div className="min-w-0">
        <div className={strong ? "" : "text-fg-muted"}>{label}</div>
        {sub && <div className="text-[11px] text-fg-subtle">{sub}</div>}
      </div>
      <div className={`shrink-0 tabular-nums ${minus && value ? "text-fg-muted" : ""}`}>{minus && value ? `− ${money(value)}` : money(value)}</div>
    </div>
  );
}

function ProfitView({ data }: { data: AccountingReport }) {
  const s = data.summary;
  const [showPack, setShowPack] = useState(false);
  const [filter, setFilter] = useState("");
  const shippingNet = Math.round((s.shippingCharged - s.shippingCost) * 100) / 100;
  const orders = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? data.orders.filter((o) => `${o.name} ${o.customer ?? ""} ${o.deliveredBy?.name ?? ""}`.toLowerCase().includes(q)) : data.orders;
  }, [data.orders, filter]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Net profit" value={s.netProfit} tone={s.netProfit >= 0 ? "text-green" : "text-pink"} big />
        <Stat label="Sales (products)" value={s.sales} note={`${s.orders} orders${s.cancelled ? ` · ${s.cancelled} cancelled` : ""}`} />
        <Stat label="Profit per order" value={s.orders ? Math.round((s.netProfit / s.orders) * 100) / 100 : 0} note="after ads" />
        <Stat label="Margin" text={s.sales ? `${Math.round((s.netProfit / s.sales) * 1000) / 10}%` : "—"} note="net profit ÷ sales" />
      </div>

      <Card className="p-4 text-sm">
        <div className="mb-1 font-semibold">How the profit is made</div>
        <Line label="Product sales" value={s.sales} sub="Shopify subtotal after discounts" />
        <Line label="Product cost" value={s.productCost} minus sub={s.missingCost ? <span className="text-amber">{s.missingCost === 1 ? "1 order has" : `${s.missingCost} orders have`} products with no cost in Shopify</span> : "Shopify unit cost × quantity"} />
        <button onClick={() => setShowPack((v) => !v)} className="block w-full text-left" aria-expanded={showPack}>
          <Line
            label={
              <span className="inline-flex items-center gap-1">
                Packaging <IconChevronDown className={`size-3.5 transition ${showPack ? "rotate-180" : ""}`} />
              </span>
            }
            value={s.packaging}
            minus
            sub={`${money(data.settings.packaging.reduce((a, c) => a + c.amount, 0))} per order`}
          />
        </button>
        {showPack && (
          <div className="mb-1 ml-3 border-l border-line pl-3">
            {s.packagingItems.map((p) => (
              <Line key={p.name} label={p.name} value={p.amount} minus />
            ))}
          </div>
        )}
        <Line
          label="Shipping (paid by customers − delivery cost)"
          value={shippingNet}
          sub={s.estimatedShipping ? `${s.estimatedShipping === 1 ? "1 order uses" : `${s.estimatedShipping} orders use`} the customer's fee until El Qemmah's transfer shows the real fee` : undefined}
        />
        <Line label="Meta ads" value={s.ads} minus sub={s.ads ? `${money(s.adsPerOrder)} per order` : "No ad charges recorded for these dates. Add them under Entries."} />
        {s.otherExpenses.map((e) => (
          <Line key={e.category} label={e.category} value={e.amount} minus />
        ))}
        <div className="mt-1 border-t border-line pt-1">
          <Line label="Net profit" value={s.netProfit} strong />
        </div>
      </Card>

      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">Orders</h2>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search order, name, deliverer" className="h-9 w-48 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon sm:w-64" />
      </div>
      {orders.length ? (
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {orders.map((o) => (
            <OrderRow key={o.id} o={o} />
          ))}
        </div>
      ) : (
        <Empty title="No orders in these dates" />
      )}
    </div>
  );
}

function Stat({ label, value, text, note, tone = "", big }: { label: string; value?: number; text?: string; note?: string; tone?: string; big?: boolean }) {
  return (
    <Card className="min-w-0 p-3.5">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={`mt-1 truncate font-semibold tabular-nums ${big ? "text-2xl" : "text-xl"} ${tone}`}>{text ?? money(value)}</div>
      {note && <div className="mt-0.5 text-[11px] text-fg-subtle">{note}</div>}
    </Card>
  );
}

function OrderRow({ o }: { o: OrderProfit }) {
  const [open, setOpen] = useState(false);
  const cost = o.productCost + o.packaging + o.ads + o.shippingCost;
  return (
    <Card className={`min-w-0 p-3 text-sm ${o.cancelled ? "opacity-60" : ""}`}>
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-3 text-left" aria-expanded={open}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{o.name}</span>
            {o.cancelled ? <Badge tone="stone">Cancelled</Badge> : o.deliveredBy ? <Badge tone="violet">{o.deliveredBy.name}</Badge> : <Badge tone={o.status === "Shipped" ? "amber" : "stone"}>{o.status}</Badge>}
            {o.missingCost && !o.cancelled && <Badge tone="amber">cost missing</Badge>}
          </div>
          <div className="mt-0.5 truncate text-xs text-fg-muted">
            <bdi>{o.customer ?? "—"}</bdi> · {o.date}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`font-semibold tabular-nums ${o.cancelled ? "" : o.profit >= 0 ? "text-green" : "text-pink"}`}>{o.cancelled ? "—" : money(o.profit)}</div>
          <div className="text-[11px] text-fg-subtle">
            {money(o.sales)} sales · {money(Math.round(cost * 100) / 100)} cost
          </div>
        </div>
      </button>
      {open && (
        <div className="mt-2 border-t border-line pt-2 text-xs">
          {o.lines.map((l, i) => (
            <div key={i} className="flex justify-between gap-3 py-0.5 text-fg-muted">
              <span dir="auto" className="min-w-0 truncate">
                {l.qty}× {l.title}
              </span>
              <span className={`shrink-0 tabular-nums ${l.unitCost == null ? "text-amber" : ""}`}>{l.unitCost == null ? "no cost" : `${money(l.unitCost)} each`}</span>
            </div>
          ))}
          <div className="mt-1 border-t border-line pt-1">
            <Line label="Product sales" value={o.sales} />
            <Line label="Shipping paid by customer" value={o.shippingCharged} />
            <Line label={o.deliveredBy?.kind === "person" ? `Shipping kept by ${o.deliveredBy.name}` : o.shippingCostKnown ? "Delivery fee (El Qemmah)" : "Delivery fee (estimate)"} value={o.shippingCost} minus />
            <Line label="Product cost" value={o.productCost} minus />
            <Line label="Packaging" value={o.packaging} minus />
            <Line label="Meta ads share" value={o.ads} minus />
            <Line label="Profit" value={o.profit} strong />
          </div>
          <a href={o.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-fg-muted hover:text-fg">
            <IconExternal className="size-3.5" /> Open in Shopify
          </a>
        </div>
      )}
    </Card>
  );
}

// ---------- settlements ----------

function SettlementsView({
  data,
  onAdd,
  onDeliverer,
}: {
  data: AccountingReport;
  onAdd: (m: "payment" | "transfer" | "expense") => void;
  onDeliverer: (orderId: string, tag: string, name: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => onAdd("payment")}>
          <IconPlus className="size-4" /> Record a payment
        </Button>
        <Button size="sm" onClick={() => onAdd("transfer")}>
          <IconPlus className="size-4" /> El Qemmah transfer
        </Button>
        <Button size="sm" onClick={() => onAdd("expense")}>
          <IconPlus className="size-4" /> Expense (Meta ads…)
        </Button>
      </div>

      {data.unassigned.length > 0 && (
        <Card className="border-amber/40 p-4">
          <div className="font-semibold">Who delivered these?</div>
          <div className="mb-2 text-xs text-fg-muted">Shipped orders with no delivery tag. Your pick is added as a tag in Shopify.</div>
          {err && <div className="mb-2 text-xs text-pink">{err}</div>}
          <div className="space-y-2">
            {data.unassigned.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm">
                <a href={o.url} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
                  {o.name}
                </a>
                <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">
                  <bdi>{o.customer}</bdi> · {money(o.total)} · {o.date}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {data.settings.deliverers.map((d) => (
                    <Button
                      key={d.tag}
                      size="sm"
                      loading={busy === `${o.id}${d.tag}`}
                      disabled={Boolean(busy)}
                      onClick={async () => {
                        setBusy(`${o.id}${d.tag}`);
                        setErr(null);
                        try {
                          await onDeliverer(o.id, d.tag, d.name);
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : String(e));
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      {d.name}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="text-xs text-fg-muted">
        Delivered orders count from <b className="text-fg">{data.settings.settlementsFrom}</b> (change it under Costs). Purchases count until they&apos;re marked settled on the Today page.
      </div>

      {data.balances.length ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.balances.map((b) => (
            <BalanceCard key={b.name} b={b} company={data.company} />
          ))}
        </div>
      ) : (
        <Empty title="Nothing to settle" />
      )}

      {data.withCourier.map((c) => (
        <Card key={c.tag} className="p-4 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <div className="font-semibold">{c.name} still holds</div>
            <div className="font-semibold tabular-nums">≈ {money(c.amount)}</div>
          </div>
          <div className="mt-0.5 text-xs text-fg-muted">
            {c.count} delivered orders not in a recorded transfer yet (product totals; their delivery fee isn&apos;t deducted until the transfer).
            {c.payee ? ` It goes to ${c.payee} when they transfer it.` : ""}
          </div>
        </Card>
      ))}
    </div>
  );
}

function BalanceCard({ b, company }: { b: AccountingReport["balances"][number]; company: string }) {
  const [open, setOpen] = useState(false);
  const owesCompany = b.balance < 0;
  return (
    <Card className="p-4 text-sm">
      <button onClick={() => setOpen((v) => !v)} className="w-full text-left" aria-expanded={open}>
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-base font-semibold">{b.name}</div>
          <div className={`text-xl font-semibold tabular-nums ${b.balance === 0 ? "text-fg-muted" : owesCompany ? "text-pink" : "text-green"}`}>{money(Math.abs(b.balance))}</div>
        </div>
        <div className="mt-0.5 flex items-center justify-between text-xs text-fg-muted">
          <span>{b.balance === 0 ? "Settled" : owesCompany ? `${b.name} pays ${company}` : `${company} pays ${b.name}`}</span>
          <IconChevronDown className={`size-4 transition ${open ? "rotate-180" : ""}`} />
        </div>
      </button>
      {open && (
        <div className="mt-2 border-t border-line pt-1">
          {b.parts.map((p) => (
            <div key={p.label} className="flex justify-between gap-3 py-1 text-xs">
              <span className="text-fg-muted">
                {p.label}
                {p.count ? ` (${p.count})` : ""}
              </span>
              <span className={`tabular-nums ${p.amount < 0 ? "text-pink" : "text-green"}`}>
                {p.amount < 0 ? "−" : "+"} {money(Math.abs(p.amount))}
              </span>
            </div>
          ))}
          <div className="mt-1 text-[11px] text-fg-subtle">+ is money {company} owes {b.name}; − is {company}&apos;s money {b.name} holds.</div>
        </div>
      )}
    </Card>
  );
}

// ---------- entries ----------

const Section = ({ title, add, children, empty }: { title: string; add: () => void; children: React.ReactNode; empty: boolean }) => (
  <section>
    <div className="mb-2 flex items-center justify-between">
      <h2 className="font-semibold">{title}</h2>
      <Button size="sm" onClick={add}>
        <IconPlus className="size-4" /> Add
      </Button>
    </div>
    {empty ? <Empty title="Nothing recorded yet" /> : <Card className="divide-y divide-line text-sm">{children}</Card>}
  </section>
);
const EntryRow = ({ main, sub, amount, onDel }: { main: React.ReactNode; sub: React.ReactNode; amount: number; onDel: () => void }) => (
  <div className="flex items-center gap-3 px-3.5 py-2.5">
    <div className="min-w-0 flex-1">
      <div className="truncate">{main}</div>
      <div className="truncate text-xs text-fg-muted">{sub}</div>
    </div>
    <div className="shrink-0 font-medium tabular-nums">{money(amount)}</div>
    <button onClick={onDel} className="shrink-0 rounded-lg p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-pink" aria-label="Delete">
      <IconTrash className="size-4" />
    </button>
  </div>
);


function EntriesView({
  data,
  onAdd,
  onDelete,
}: {
  data: AccountingReport;
  onAdd: (m: "payment" | "transfer" | "expense") => void;
  onDelete: (kind: "expense" | "payment" | "transfer", id: string) => Promise<void>;
}) {
  const del = (kind: "expense" | "payment" | "transfer", id: string, what: string) => {
    if (window.confirm(`Delete ${what}?`)) void onDelete(kind, id);
  };
  return (
    <div className="space-y-6">
      <Section title="Expenses" add={() => onAdd("expense")} empty={!data.expenses.length}>
        {data.expenses.map((e) => (
          <EntryRow key={e.id} main={`${e.category} · paid by ${e.paidBy}`} sub={[e.date, e.reference, e.note].filter(Boolean).join(" · ")} amount={e.amount} onDel={() => del("expense", e.id, `this ${e.category} expense`)} />
        ))}
      </Section>
      <Section title="Courier transfers" add={() => onAdd("transfer")} empty={!data.transfers.length}>
        {data.transfers.map((t) => (
          <EntryRow
            key={t.id}
            main={`${data.settings.deliverers.find((d) => d.tag === t.courier)?.name ?? t.courier} → ${t.receivedBy}`}
            sub={`${t.date} · ${t.orders.length} orders${t.reference ? ` · ${t.reference}` : ""}`}
            amount={t.amount}
            onDel={() => del("transfer", t.id, "this transfer")}
          />
        ))}
      </Section>
      <Section title="Payments" add={() => onAdd("payment")} empty={!data.payments.length}>
        {data.payments.map((p) => (
          <EntryRow key={p.id} main={`${p.from} → ${p.to}`} sub={[p.date, p.note].filter(Boolean).join(" · ")} amount={p.amount} onDel={() => del("payment", p.id, "this payment")} />
        ))}
      </Section>
    </div>
  );
}

// ---------- forms ----------

function useForm(onSave: (v: unknown) => Promise<void>, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (v: unknown) => {
    setBusy(true);
    setErr(null);
    try {
      await onSave(v);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, submit };
}

const Label = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1 block text-xs text-fg-muted">{label}</span>
    {children}
  </label>
);

function Footer({ onClose, onSave, busy, label = "Save" }: { onClose: () => void; onSave: () => void; busy: boolean; label?: string }) {
  return (
    <>
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button variant="primary" loading={busy} onClick={onSave}>
        {label}
      </Button>
    </>
  );
}

function ExpenseModal({ data, onClose, onSave }: { data: AccountingReport; onClose: () => void; onSave: (v: unknown) => Promise<void> }) {
  const [v, setV] = useState({ date: data.today, category: data.settings.adsCategory, amount: "", paidBy: "Michael", reference: "", note: "" });
  const f = useForm(onSave, onClose);
  const categories = [...new Set([data.settings.adsCategory, ...data.expenses.map((e) => e.category)])];
  return (
    <Modal title="Add an expense" onClose={onClose} footer={<Footer onClose={onClose} busy={f.busy} onSave={() => f.submit(v)} />}>
      <div className="space-y-3">
        <Label label="What for">
          <input list="expense-categories" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} className={field} />
          <datalist id="expense-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Label>
        <div className="grid grid-cols-2 gap-3">
          <Label label="Amount (EGP)">
            <input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} className={field} />
          </Label>
          <Label label="Date">
            <input type="date" max={data.today} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} className={field} />
          </Label>
        </div>
        <Label label="Paid by">
          <select value={v.paidBy} onChange={(e) => setV({ ...v, paidBy: e.target.value })} className={field}>
            {data.parties.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Label>
        <Label label="Reference (optional, e.g. Meta invoice FBADS-…)">
          <input value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} className={field} />
        </Label>
        {v.category === data.settings.adsCategory && <div className="text-xs text-fg-muted">Each Meta charge is spread over the days since the previous charge, then shared equally between that period&apos;s orders.</div>}
        {f.err && <div className="text-sm text-pink">{f.err}</div>}
      </div>
    </Modal>
  );
}

function PaymentModal({ data, onClose, onSave }: { data: AccountingReport; onClose: () => void; onSave: (v: unknown) => Promise<void> }) {
  const [v, setV] = useState({ date: data.today, from: data.parties[1] ?? "", to: data.company, amount: "", note: "" });
  const f = useForm(onSave, onClose);
  return (
    <Modal title="Record a payment" onClose={onClose} footer={<Footer onClose={onClose} busy={f.busy} onSave={() => f.submit(v)} />}>
      <div className="space-y-3">
        <div className="text-xs text-fg-muted">Money handed over to settle balances, e.g. Andrew pays {data.company} for his deliveries, or {data.company} pays Michael back for ads.</div>
        <div className="grid grid-cols-2 gap-3">
          <Label label="From">
            <select value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} className={field}>
              {data.parties.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Label>
          <Label label="To">
            <select value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} className={field}>
              {data.parties.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Label>
          <Label label="Amount (EGP)">
            <input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} className={field} />
          </Label>
          <Label label="Date">
            <input type="date" max={data.today} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} className={field} />
          </Label>
        </div>
        <Label label="Note (optional)">
          <input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} className={field} />
        </Label>
        {f.err && <div className="text-sm text-pink">{f.err}</div>}
      </div>
    </Modal>
  );
}

function TransferModal({ data, onClose, onSave }: { data: AccountingReport; onClose: () => void; onSave: (v: unknown) => Promise<void> }) {
  const couriers = data.settings.deliverers.filter((d) => d.kind === "courier");
  const [courier, setCourier] = useState(couriers[0]?.tag ?? "");
  const [date, setDate] = useState(data.today);
  const [receivedBy, setReceivedBy] = useState(data.settings.courierPayee[courier] ?? "Mark");
  const [reference, setReference] = useState("");
  const [picked, setPicked] = useState<Record<string, { collected: string; fee: string }>>({});
  const [amount, setAmount] = useState("");
  const f = useForm(onSave, onClose);
  const pending = data.awaitingTransfer.filter((o) => o.courier === courier);
  const sum = Object.values(picked).reduce((s, o) => s + (Number(o.collected) || 0) - (Number(o.fee) || 0), 0);

  return (
    <Modal
      title="El Qemmah transfer"
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          busy={f.busy}
          onSave={() =>
            f.submit({
              courier,
              date,
              receivedBy,
              reference,
              amount: amount ? Number(amount) : Math.round(sum * 100) / 100,
              orders: Object.entries(picked).map(([name, o]) => ({ name, collected: Number(o.collected) || 0, fee: Number(o.fee) || 0 })),
            })
          }
        />
      }
    >
      <div className="space-y-3">
        <div className="text-xs text-fg-muted">Tick the orders in the courier&apos;s settlement and enter the fee they took for each. The net amount is what {receivedBy} received.</div>
        <div className="grid grid-cols-2 gap-3">
          {couriers.length > 1 && (
            <Label label="Courier">
              <select
                value={courier}
                onChange={(e) => {
                  setCourier(e.target.value);
                  setPicked({});
                }}
                className={field}
              >
                {couriers.map((c) => (
                  <option key={c.tag} value={c.tag}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Label>
          )}
          <Label label="Received by">
            <select value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} className={field}>
              {data.parties.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Label>
          <Label label="Date">
            <input type="date" max={data.today} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
          </Label>
          <Label label="Reference (optional)">
            <input value={reference} onChange={(e) => setReference(e.target.value)} className={field} />
          </Label>
        </div>
        <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl ring-1 ring-line">
          {pending.length ? (
            pending.map((o) => {
              const p = picked[o.name];
              return (
                <div key={o.name} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <label className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(p)}
                      onChange={(e) =>
                        setPicked((cur) => {
                          const next = { ...cur };
                          if (e.target.checked) next[o.name] = { collected: String(o.collected), fee: String(o.shipping) };
                          else delete next[o.name];
                          return next;
                        })
                      }
                      className="size-4 accent-[var(--color-neon)]"
                    />
                    <span className="font-medium">{o.name}</span>
                    <span className="text-xs text-fg-muted">{o.date}</span>
                  </label>
                  {p && (
                    <div className="flex gap-2">
                      <input aria-label={`${o.name} collected`} inputMode="decimal" value={p.collected} onChange={(e) => setPicked({ ...picked, [o.name]: { ...p, collected: e.target.value } })} className="h-8 w-24 rounded-lg bg-surface-2 px-2 text-xs ring-1 ring-inset ring-line-strong" />
                      <input aria-label={`${o.name} fee`} inputMode="decimal" value={p.fee} onChange={(e) => setPicked({ ...picked, [o.name]: { ...p, fee: e.target.value } })} className="h-8 w-20 rounded-lg bg-surface-2 px-2 text-xs ring-1 ring-inset ring-line-strong" />
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="p-3 text-sm text-fg-muted">No delivered orders waiting for a transfer.</div>
          )}
        </div>
        {Object.keys(picked).length > 0 && <div className="text-right text-[11px] text-fg-subtle">collected · fee per order</div>}
        <Label label={`Amount received (EGP), calculated: ${money(Math.round(sum * 100) / 100)}`}>
          <input inputMode="decimal" placeholder={String(Math.round(sum * 100) / 100)} value={amount} onChange={(e) => setAmount(e.target.value)} className={field} />
        </Label>
        {f.err && <div className="text-sm text-pink">{f.err}</div>}
      </div>
    </Modal>
  );
}

function SettingsModal({ settings, parties, onClose, onSave }: { settings: AccountingSettings; parties: string[]; onClose: () => void; onSave: (v: unknown) => Promise<void> }) {
  const [s, setS] = useState(settings);
  const f = useForm(onSave, onClose);
  return (
    <Modal title="Costs and delivery" onClose={onClose} footer={<Footer onClose={onClose} busy={f.busy} onSave={() => f.submit(s)} />}>
      <div className="space-y-5 text-sm">
        <section>
          <div className="mb-1 font-semibold">Packaging per order</div>
          <div className="space-y-2">
            {s.packaging.map((c, i) => (
              <div key={i} className="flex gap-2">
                <input aria-label="Name" value={c.name} onChange={(e) => setS({ ...s, packaging: s.packaging.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} className={field} />
                <input aria-label="EGP" inputMode="decimal" value={c.amount} onChange={(e) => setS({ ...s, packaging: s.packaging.map((x, j) => (j === i ? { ...x, amount: e.target.value as unknown as number } : x)) })} className={`${field} w-24`} />
                <button onClick={() => setS({ ...s, packaging: s.packaging.filter((_, j) => j !== i) })} className="rounded-lg px-2 text-fg-subtle hover:text-pink" aria-label="Remove">
                  <IconTrash className="size-4" />
                </button>
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setS({ ...s, packaging: [...s.packaging, { name: "", amount: 0 }] })}>
              <IconPlus className="size-4" /> Add a cost
            </Button>
          </div>
        </section>

        <section>
          <div className="mb-1 font-semibold">Who delivers (Shopify tag → name)</div>
          <div className="space-y-2">
            {s.deliverers.map((d, i) => {
              const set = (patch: Partial<typeof d>) => setS({ ...s, deliverers: s.deliverers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="flex flex-wrap gap-2">
                  <input aria-label="Tag" placeholder="Tag" value={d.tag} onChange={(e) => set({ tag: e.target.value })} className={`${field} w-28`} />
                  <input aria-label="Name" placeholder="Name" value={d.name} onChange={(e) => set({ name: e.target.value })} className={`${field} w-32 flex-1`} />
                  <select aria-label="Kind" value={d.kind} onChange={(e) => set({ kind: e.target.value as "person" | "courier" })} className={`${field} w-36`}>
                    <option value="person">Person (keeps shipping)</option>
                    <option value="courier">Courier company</option>
                  </select>
                  {d.kind === "courier" && (
                    <select aria-label="Transfers go to" value={s.courierPayee[d.tag] ?? ""} onChange={(e) => setS({ ...s, courierPayee: { ...s.courierPayee, [d.tag]: e.target.value } })} className={`${field} w-36`}>
                      <option value="">Transfers go to…</option>
                      {parties.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  )}
                  <button onClick={() => setS({ ...s, deliverers: s.deliverers.filter((_, j) => j !== i) })} className="rounded-lg px-2 text-fg-subtle hover:text-pink" aria-label="Remove">
                    <IconTrash className="size-4" />
                  </button>
                </div>
              );
            })}
            <Button size="sm" variant="ghost" onClick={() => setS({ ...s, deliverers: [...s.deliverers, { tag: "", name: "", kind: "person" }] })}>
              <IconPlus className="size-4" /> Add someone
            </Button>
          </div>
        </section>

        <Label label="Count delivered orders in settlements from">
          <input type="date" value={s.settlementsFrom} onChange={(e) => setS({ ...s, settlementsFrom: e.target.value })} className={field} />
        </Label>
        {f.err && <div className="text-pink">{f.err}</div>}
      </div>
    </Modal>
  );
}
