"use client";

import { useMemo, useState } from "react";
import type { BoardData, BoardItem, Stage } from "@/lib/confirm/flow";
import type { QemmahSettings, ZoneRule } from "@/lib/confirm/qemmah";
import { IconAlert, IconChat, IconCheck, IconExternal, IconPlus, IconSearch, IconSend, IconSettings, IconTrash, IconTruck, IconX } from "@/components/icons";
import { api, Badge, Button, Card, Empty, ErrorBox, LinkButton, Modal, money, PageHeader, Skeleton, timeAgo, useApi, useToast } from "@/components/ui";

const STAGES: { key: Stage; label: string; tone: "red" | "amber" | "violet" | "accent" | "green"; hint: string }[] = [
  { key: "new", label: "New", tone: "red", hint: "No confirmation sent yet" },
  { key: "waiting", label: "Waiting reply", tone: "amber", hint: "WhatsApp sent, no answer yet" },
  { key: "review", label: "Needs you", tone: "violet", hint: "Cancel, change, unclear or no reply" },
  { key: "to_ship", label: "Confirmed · to ship", tone: "accent", hint: "Confirmed, no El Qemmah shipment yet" },
  { key: "shipped", label: "Shipped", tone: "green", hint: "Has a tracking number or is fulfilled" },
];
const stageInfo = (s: Stage) => STAGES.find((x) => x.key === s)!;

export default function OrdersPage() {
  const { data, error, loading, reload } = useApi<BoardData>("/api/confirmations");
  const toast = useToast();
  const [filter, setFilter] = useState<Stage | "all">("all");
  const [q, setQ] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [shippingOpen, setShippingOpen] = useState(false);
  const [cycling, setCycling] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: data?.items.length ?? 0 };
    for (const s of STAGES) c[s.key] = data?.items.filter((i) => i.stage === s.key).length ?? 0;
    return c;
  }, [data]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^#/, "");
    const order: Record<Stage, number> = { review: 0, new: 1, waiting: 2, to_ship: 3, shipped: 4 };
    return (data?.items ?? [])
      .filter((i) => filter === "all" || i.stage === filter)
      .filter(
        (i) =>
          !needle ||
          i.name.toLowerCase().includes(needle) ||
          (i.customerName ?? "").toLowerCase().includes(needle) ||
          (i.phone ?? "").replace(/\D/g, "").includes(needle.replace(/\D/g, "") || "~") ||
          (i.tracking ?? "").toLowerCase().includes(needle),
      )
      .sort((a, b) => (filter === "all" ? order[a.stage] - order[b.stage] : 0) || b.createdAt.localeCompare(a.createdAt));
  }, [data, filter, q]);

  async function runCycle() {
    setCycling(true);
    try {
      const r = await api<{ log?: string[]; skipped?: string }>("/api/confirmations", { json: { action: "run-cycle" } });
      toast.show(r.skipped ?? (r.log?.length ? r.log.join(" · ") : "Nothing to send right now"));
      reload();
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), "err");
    } finally {
      setCycling(false);
    }
  }

  const s = data?.setup;
  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={data ? `Confirmation and shipping · last ${data.days} days · updated ${timeAgo(data.generatedAt)}` : "Loading…"}
        onRefresh={reload}
        loading={loading}
      >
        <Button size="sm" variant="secondary" onClick={() => setShippingOpen(true)}>
          <IconTruck className="size-4" /> <span className="hidden sm:inline">Shipping zones</span>
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setSetupOpen(true)}>
          <IconSettings className="size-4" /> <span className="hidden sm:inline">Setup</span>
        </Button>
      </PageHeader>

      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Skeleton rows={5} />}

      {data && s && (
        <>
          {s.testPhone && (
            <div className="mb-3 flex items-start gap-3 rounded-2xl border border-cyan/30 bg-cyan/10 p-4 text-sm text-cyan">
              <IconChat className="mt-0.5 size-5" />
              <div className="flex-1">
                <b>Test mode.</b> Every WhatsApp message goes to <bdi className="tabular-nums">+{s.testPhone}</bdi>, never to customers. Reply from that
                phone to test the flow.
              </div>
            </div>
          )}
          {(s.dryRun || !s.whatsapp || !s.qemmah) && (
            <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber/30 bg-amber/10 p-4 text-sm text-amber">
              <IconAlert className="mt-0.5 size-5" />
              <div className="flex-1 space-y-0.5">
                {s.dryRun && (
                  <div>
                    <b>Dry run is on.</b> Buttons only record what would happen: no WhatsApp messages, no Shopify changes, no shipments.
                  </div>
                )}
                {!s.whatsapp && <div>WhatsApp isn&apos;t connected yet, so confirmations can&apos;t be sent automatically.</div>}
                {!s.qemmah && <div>El Qemmah API isn&apos;t connected yet: confirmed orders wait in “to ship” and you can enter the tracking number by hand.</div>}
              </div>
              <button className="font-medium underline" onClick={() => setSetupOpen(true)}>
                Setup
              </button>
            </div>
          )}

          <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3">
            {STAGES.map((st) => (
              <button
                key={st.key}
                onClick={() => setFilter(filter === st.key ? "all" : st.key)}
                title={st.hint}
                className={`rounded-2xl border bg-surface px-3 py-3 text-left transition hover:border-line-strong ${
                  filter === st.key ? "border-neon ring-1 ring-neon/50" : "border-line"
                }`}
              >
                <div className="text-2xl font-semibold tabular-nums">{counts[st.key]}</div>
                <div className="flex items-center gap-1.5 text-xs text-fg-muted">
                  <Dot tone={st.tone} /> {st.label}
                </div>
              </button>
            ))}
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Order #, name, phone or tracking"
                className="h-10 w-full rounded-xl bg-surface-2 pl-9 pr-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon"
              />
            </div>
            {filter !== "all" && (
              <Button size="sm" variant="ghost" onClick={() => setFilter("all")}>
                <IconX className="size-4" /> {stageInfo(filter).label}
              </Button>
            )}
            {(s.whatsapp || s.dryRun) && (
              <Button size="sm" variant="secondary" loading={cycling} onClick={runCycle} title="Send to new orders (if auto-send is on), reminders and no-reply checks">
                <IconSend className="size-4" /> Run now
              </Button>
            )}
          </div>

          {data.unmatched.length > 0 && <Unmatched items={data.unmatched} onDone={reload} onError={(m) => toast.show(m, "err")} />}

          {shown.length === 0 ? (
            <Empty title={data.items.length ? "No orders match" : "No orders in this period"} />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {shown.map((item) => (
                <OrderCard
                  key={item.orderId}
                  item={item}
                  setup={s}
                  onDone={(msg) => {
                    toast.show(msg);
                    reload();
                  }}
                  onError={(m) => {
                    toast.show(m, "err");
                    reload();
                  }}
                />
              ))}
            </div>
          )}

          {setupOpen && <SetupModal setup={s} onClose={() => setSetupOpen(false)} />}
          {shippingOpen && (
            <ShippingModal
              initial={data.qemmah}
              onClose={() => setShippingOpen(false)}
              onSaved={() => {
                setShippingOpen(false);
                toast.show("Shipping settings saved");
                reload();
              }}
              onError={(m) => toast.show(m, "err")}
            />
          )}
        </>
      )}
      {toast.node}
    </>
  );
}

function Dot({ tone }: { tone: "red" | "amber" | "violet" | "accent" | "green" }) {
  const c = { red: "bg-pink", amber: "bg-amber", violet: "bg-violet", accent: "bg-neon", green: "bg-green" }[tone];
  return <span className={`inline-block size-2 rounded-full ${c}`} />;
}

const LABEL_TONE = { CONFIRM: "green", CANCEL: "red", CHANGE: "amber", UNCLEAR: "violet", IGNORE: "stone" } as const;

function OrderCard({
  item,
  setup,
  onDone,
  onError,
}: {
  item: BoardItem;
  setup: BoardData["setup"];
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [tracking, setTracking] = useState("");
  const st = stageInfo(item.stage);
  const r = item.record;
  const canSend = setup.whatsapp || setup.dryRun;

  async function act(action: string, done: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      await api("/api/confirmations", { json: { action, orderId: item.orderId, ...extra } });
      onDone(done);
      setTrackingOpen(false);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const lastReply = r?.replies[r.replies.length - 1];

  return (
    <Card className="flex flex-col p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <a href={item.adminUrl} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
              {item.name}
            </a>
            <Badge tone={st.tone === "accent" ? "accent" : st.tone}>{st.label}</Badge>
            {item.financialStatus === "PAID" && <Badge tone="stone">Paid</Badge>}
          </div>
          <div className="mt-0.5 text-sm text-fg-muted">
            <bdi>{item.customerName ?? "Customer"}</bdi>
            {item.phone && <span className="tabular-nums"> · {item.phone}</span>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-sm font-semibold tabular-nums">{money(item.total)}</div>
          {item.outstanding > 0 && item.outstanding !== item.total && <div className="text-[11px] text-fg-muted">collect {money(item.outstanding)}</div>}
          <div className="text-[11px] text-fg-muted">{timeAgo(item.createdAt)}</div>
        </div>
      </div>

      <div dir="auto" className="mt-1.5 line-clamp-2 text-start text-xs text-fg-muted">
        {item.items}
      </div>
      {item.address && (
        <div dir="auto" className="mt-1 flex flex-wrap items-center gap-1.5 text-start text-xs text-fg-muted">
          <span className="min-w-0 truncate">{item.address}</span>
          {(item.stage === "to_ship" || item.stage === "review") &&
            (item.zone ? <Badge tone="cyan">{item.zone}</Badge> : <Badge tone="amber">No zone</Badge>)}
        </div>
      )}

      {item.reviewReason && (
        <div className="mt-2 rounded-lg bg-violet/10 px-2.5 py-1.5 text-xs text-violet ring-1 ring-inset ring-violet/30">{item.reviewReason}</div>
      )}
      {lastReply && (
        <div className="mt-2 flex items-start gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
          <IconChat className="mt-0.5 size-3.5 text-fg-muted" />
          <div dir="auto" className="min-w-0 flex-1 text-start">
            “{lastReply.text || lastReply.payload}”
          </div>
          <Badge tone={LABEL_TONE[lastReply.label]}>{lastReply.label.toLowerCase()}</Badge>
        </div>
      )}
      {r?.suggestion && item.stage === "review" && (
        <div className="mt-1.5 text-xs text-fg-muted">
          Claude reads it as <b className="text-fg">{r.suggestion.label.toLowerCase()}</b>: {r.suggestion.reason}
        </div>
      )}
      {item.shipError && item.stage === "to_ship" && <div className="mt-2 text-xs text-amber">{item.shipError}</div>}
      {item.tracking && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <IconTruck className="size-4 text-green" />
          <span className="text-fg-muted">El Qemmah</span>
          {setup.trackingUrl ? (
            <a className="font-medium text-green underline" target="_blank" rel="noreferrer" href={setup.trackingUrl.replace("{tracking}", encodeURIComponent(item.tracking))}>
              {item.tracking}
            </a>
          ) : (
            <b className="tabular-nums text-green">{item.tracking}</b>
          )}
        </div>
      )}

      {r && r.events.length > 0 && (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer text-fg-muted hover:text-fg">History · {r.events.length}</summary>
          <ol className="mt-1.5 space-y-1 border-l border-line pl-3">
            {[...r.events].reverse().map((e, i) => (
              <li key={i} className="text-fg-muted">
                <span className="tabular-nums">{new Date(e.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>{" "}
                <span className={e.by === "customer" ? "text-fg" : ""} dir="auto">
                  {e.by === "customer" ? "Customer: " : e.by === "admin" ? "You: " : ""}
                  {e.text}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}

      {trackingOpen && (
        <div className="mt-3 flex gap-2">
          <input
            autoFocus
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            placeholder="El Qemmah shipment number"
            className="h-9 min-w-0 flex-1 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon"
          />
          <Button size="sm" variant="primary" className="h-9" loading={busy === "tracking"} disabled={!tracking.trim()} onClick={() => act("tracking", `Saved tracking for ${item.name}`, { tracking })}>
            Save
          </Button>
          <Button size="sm" variant="ghost" className="h-9" onClick={() => setTrackingOpen(false)}>
            Cancel
          </Button>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
        {item.waId && (
          <LinkButton href={`https://wa.me/${item.waId}`} external className="text-green ring-green/40">
            <IconChat className="size-4" /> Chat
          </LinkButton>
        )}
        <LinkButton href={item.adminUrl} external>
          <IconExternal className="size-4" /> Shopify
        </LinkButton>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {(item.stage === "new" || item.stage === "waiting" || (item.stage === "review" && !r?.attention)) && canSend && item.waId && (
            <Button size="sm" variant="secondary" loading={busy === "send"} onClick={() => act("send", `WhatsApp sent for ${item.name}`)}>
              <IconSend className="size-4" /> {item.stage === "new" ? "Send WhatsApp" : "Resend"}
            </Button>
          )}
          {item.stage === "review" && (
            <>
              {!item.tags.includes("customer-wants-cancel") && (
                <Button size="sm" variant="ghost" loading={busy === "cancel-request"} onClick={() => act("cancel-request", `${item.name} marked as cancel request`)}>
                  Cancel request
                </Button>
              )}
              <Button size="sm" variant="ghost" loading={busy === "clear-review"} onClick={() => act("clear-review", `Cleared ${item.name}`)}>
                Clear
              </Button>
            </>
          )}
          {(item.stage === "new" || item.stage === "waiting" || (item.stage === "review" && !r?.attention)) && (
            <Button size="sm" variant="success" loading={busy === "confirm"} onClick={() => act("confirm", `${item.name} confirmed`)}>
              <IconCheck className="size-4" /> Confirm
            </Button>
          )}
          {item.stage === "to_ship" && !trackingOpen && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setTrackingOpen(true)}>
                Enter tracking
              </Button>
              <Button size="sm" variant="soft" loading={busy === "ship"} onClick={() => act("ship", `Shipment created for ${item.name}`)}>
                <IconTruck className="size-4" /> Create shipment
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

function Unmatched({ items, onDone, onError }: { items: BoardData["unmatched"]; onDone: () => void; onError: (m: string) => void }) {
  async function dismiss(id: string) {
    try {
      await api("/api/confirmations", { json: { action: "dismiss-unmatched", id } });
      onDone();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <details className="mb-4 rounded-2xl border border-violet/30 bg-violet/5" open>
      <summary className="cursor-pointer list-none px-4 py-3 text-sm">
        <span className="font-medium">WhatsApp replies not tied to an order</span> <Badge tone="violet">{items.length}</Badge>
      </summary>
      <div className="divide-y divide-line border-t border-violet/20">
        {items.map((u) => (
          <div key={u.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <div dir="auto" className="text-start">
                “{u.text}”
              </div>
              <div className="text-xs text-fg-muted">
                +{u.from} · {timeAgo(u.at)} · {u.reason}
                {u.candidates.length ? ` (${u.candidates.join(", ")})` : ""}
              </div>
            </div>
            <LinkButton href={`https://wa.me/${u.from}`} external className="text-green ring-green/40">
              <IconChat className="size-4" />
            </LinkButton>
            <Button size="sm" variant="ghost" onClick={() => dismiss(u.id)} aria-label="Dismiss">
              <IconX className="size-4" />
            </Button>
          </div>
        ))}
      </div>
    </details>
  );
}

function Row({ label, ok, children }: { label: string; ok?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <span className={`mt-1.5 inline-block size-2 shrink-0 rounded-full ${ok === undefined ? "bg-fg-subtle" : ok ? "bg-green" : "bg-pink"}`} />
      <div className="w-32 shrink-0 text-fg-muted">{label}</div>
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

function SetupModal({ setup, onClose }: { setup: BoardData["setup"]; onClose: () => void }) {
  const code = (t: string) => <code className="rounded bg-surface-3 px-1 text-xs">{t}</code>;
  return (
    <Modal title="Confirmation setup" onClose={onClose}>
      <div className="divide-y divide-line text-sm">
        <Row label="Mode" ok={!setup.dryRun}>
          {setup.dryRun ? <>Dry run (set {code("CONFIRM_DRY_RUN=false")} to go live)</> : "Live"}
        </Row>
        <Row label="WhatsApp" ok={setup.whatsapp}>
          {setup.whatsapp ? "Connected" : <>Set {code("WHATSAPP_TOKEN")} and {code("WHATSAPP_PHONE_NUMBER_ID")} on Netlify</>}
          {setup.businessNumber && <div className="mt-1 text-xs text-fg-muted">Business number +{setup.businessNumber}</div>}
        </Row>
        <Row label="Test mode" ok={undefined}>
          {setup.testPhone ? (
            <>All messages go to +{setup.testPhone}. Remove {code("CONFIRM_TEST_PHONE")} to message real customers.</>
          ) : (
            <>Off: messages go to customers</>
          )}
        </Row>
        <Row label="Webhook" ok={setup.whatsappSecret}>
          <div>Callback URL: {code(setup.webhookUrl)}</div>
          <div className="mt-1">Verify token: {setup.verifyToken ? code(setup.verifyToken) : <>set {code("WHATSAPP_APP_SECRET")} first</>}</div>
          <div className="mt-1 text-xs text-fg-muted">In the Meta app → WhatsApp → Configuration, subscribe to “messages”.</div>
        </Row>
        <Row label="Template" ok={undefined}>
          {code(setup.template)} · body {"{{1}}"} first name, {"{{2}}"} items, {"{{3}}"} address, {"{{4}}"} total · buttons Confirm / Cancel
        </Row>
        <Row label="Auto-send" ok={setup.autoSend}>
          {setup.autoSend ? "Every new order is messaged automatically" : <>Off: send from this page, or set {code("CONFIRM_AUTO_SEND=true")}</>}
        </Row>
        <Row label="Follow-up" ok={undefined}>
          One reminder after {setup.reminderHours}h, “no reply” after {setup.giveUpHours}h
        </Row>
        <Row label="El Qemmah" ok={setup.qemmah}>
          {setup.qemmah ? (
            <>Connected{setup.autoShip ? ", shipments are created right after a confirmation" : ""}</>
          ) : (
            <>Waiting for El Qemmah&apos;s API token and docs ({code("QEMMAH_API_TOKEN")}, {code("QEMMAH_ADAPTER_READY=1")})</>
          )}
        </Row>
        <Row label="Never automatic" ok={undefined}>
          Cancelling, refunding, editing or fulfilling orders. Cancel requests are only tagged for you.
        </Row>
      </div>
    </Modal>
  );
}

function ShippingModal({
  initial,
  onClose,
  onSaved,
  onError,
}: {
  initial: QemmahSettings;
  onClose: () => void;
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const [s, setS] = useState<QemmahSettings>(initial);
  const [saving, setSaving] = useState(false);
  const d = s.defaults;
  const setD = (patch: Partial<QemmahSettings["defaults"]>) => setS({ ...s, defaults: { ...d, ...patch } });
  const setSender = (patch: Partial<QemmahSettings["defaults"]["sender"]>) => setD({ sender: { ...d.sender, ...patch } });
  const setZone = (i: number, patch: Partial<ZoneRule>) => setS({ ...s, zones: s.zones.map((z, j) => (j === i ? { ...z, ...patch } : z)) });

  async function save() {
    setSaving(true);
    try {
      await api("/api/confirmations", { json: { action: "save-shipping", settings: s } });
      onSaved();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const input = "h-9 w-full rounded-lg bg-surface-2 px-2.5 text-sm ring-1 ring-inset ring-line-strong outline-none focus:ring-2 focus:ring-neon";
  const field = (label: string, el: React.ReactNode) => (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium text-fg-muted">{label}</span>
      {el}
    </label>
  );
  const num = (v: number, on: (n: number) => void) => (
    <input inputMode="decimal" className={input} value={v} onChange={(e) => on(Number(e.target.value.replace(/[^\d.]/g, "")) || 0)} />
  );

  return (
    <Modal
      title="El Qemmah shipping"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" loading={saving} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-fg-muted">
        El Qemmah picks city and area from its own list, so each Shopify city/area needs its zone and subzone codes (ask El Qemmah for the list). A rule matches
        when any of its comma-separated words appears in the order&apos;s city, governorate or address.
      </p>
      <div className="mb-2 text-sm font-medium">Shipping zones</div>
      <div className="space-y-2">
        {s.zones.map((z, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_5rem_5rem_auto] items-end gap-1.5">
            {field("Matches", <input className={input} value={z.match} placeholder="Maadi, المعادي" onChange={(e) => setZone(i, { match: e.target.value })} />)}
            {field("Name", <input className={input} value={z.label} placeholder="Cairo · Maadi" onChange={(e) => setZone(i, { label: e.target.value })} />)}
            {field("Zone id", <input className={input} value={z.zoneId} onChange={(e) => setZone(i, { zoneId: e.target.value })} />)}
            {field("Subzone", <input className={input} value={z.subzoneId} onChange={(e) => setZone(i, { subzoneId: e.target.value })} />)}
            <Button size="sm" variant="ghost" className="h-9" aria-label="Remove zone" onClick={() => setS({ ...s, zones: s.zones.filter((_, j) => j !== i) })}>
              <IconTrash className="size-4" />
            </Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => setS({ ...s, zones: [...s.zones, { match: "", label: "", zoneId: "", subzoneId: "" }] })}>
          <IconPlus className="size-4" /> Add zone
        </Button>
      </div>

      <div className="mb-2 mt-5 text-sm font-medium">Defaults for every shipment</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {field("نوع الطلب (code)", <input className={input} value={d.shipmentTypeCode} onChange={(e) => setD({ shipmentTypeCode: e.target.value })} />)}
        {field("الخدمة (id)", <input className={input} value={d.serviceId} onChange={(e) => setD({ serviceId: e.target.value })} />)}
        {field("نوع السعر (code)", <input className={input} value={d.priceTypeCode} onChange={(e) => setD({ priceTypeCode: e.target.value })} />)}
        {field("نوع الدفع (code)", <input className={input} value={d.paymentTypeCode} onChange={(e) => setD({ paymentTypeCode: e.target.value })} />)}
        {field("Weight kg (if products have none)", num(d.weightKg, (n) => setD({ weightKg: n })))}
        {field(
          "Can be opened",
          <select className={input} value={d.openable ? "y" : "n"} onChange={(e) => setD({ openable: e.target.value === "y" })}>
            <option value="n">No</option>
            <option value="y">Yes</option>
          </select>,
        )}
        {field("Length cm", num(d.lengthCm, (n) => setD({ lengthCm: n })))}
        {field("Width cm", num(d.widthCm, (n) => setD({ widthCm: n })))}
        {field("Height cm", num(d.heightCm, (n) => setD({ heightCm: n })))}
      </div>

      <div className="mb-2 mt-5 text-sm font-medium">Sender (pickup)</div>
      <div className="grid grid-cols-2 gap-2">
        {field("Name", <input className={input} value={d.sender.name} onChange={(e) => setSender({ name: e.target.value })} />)}
        {field("Mobile", <input className={input} value={d.sender.mobile} onChange={(e) => setSender({ mobile: e.target.value })} />)}
        <div className="col-span-2">{field("Address", <input className={input} value={d.sender.address} onChange={(e) => setSender({ address: e.target.value })} />)}</div>
        {field("Zone id", <input className={input} value={d.sender.zoneId} onChange={(e) => setSender({ zoneId: e.target.value })} />)}
        {field("Subzone id", <input className={input} value={d.sender.subzoneId} onChange={(e) => setSender({ subzoneId: e.target.value })} />)}
      </div>
    </Modal>
  );
}
