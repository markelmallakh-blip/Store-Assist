import { config, qemmahConfigured, whatsappConfigured } from "@/lib/config";
import { adminOrderUrl } from "@/lib/shopify/client";
import { addOrderTags, setMetafields } from "@/lib/shopify/mutations";
import { getFlowOrder, listFlowOrders, removeOrderTags, type FlowOrder } from "@/lib/shopify/confirm-orders";
import { classifyByRules, suggestWithClaude, type Classification } from "./classify";
import { createQemmahShipment, findZone, getQemmahSettings, QemmahNotConfigured } from "./qemmah";
import {
  addEvent,
  addUnmatched,
  getRecord,
  legacyIdOf,
  listRecords,
  listUnmatched,
  newRecord,
  saveRecord,
  type FlowRecord,
} from "./store";
import { sendConfirmationTemplate, sendText, toWaId, type InboundMessage, type StatusUpdate } from "./whatsapp";

/**
 * The order confirmation flow:
 *   new order → WhatsApp template → customer reply → CONFIRM: Shopify confirmed + El Qemmah shipment
 *                                                   → anything else: tagged for the admin (never cancelled automatically)
 * Safety: customers never chat with an AI; only fixed texts are sent; a shipment is created only after a CONFIRM.
 */

const T = config.confirmFlow.tags;
const dry = () => config.whatsapp.dryRun;
const hours = (iso: string | undefined) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : Infinity);
const has = (o: FlowOrder, tag: string) => o.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- Shopify writes (skipped in dry run) ----------

async function tagAdd(orderId: string, tags: string[]) {
  if (!dry()) await addOrderTags(orderId, tags);
}
async function tagRemove(orderId: string, tags: string[]) {
  if (!dry()) await removeOrderTags(orderId, tags);
}
async function setConfirmedField(orderId: string) {
  if (dry()) return;
  await setMetafields([{ ownerId: orderId, namespace: config.confirmation.namespace, key: config.confirmation.key, type: "boolean", value: "true" }]);
}
async function setTrackingField(orderId: string, tracking: string) {
  if (dry()) return;
  const m = config.confirmFlow.trackingMetafield;
  await setMetafields([{ ownerId: orderId, namespace: m.namespace, key: m.key, type: "single_line_text_field", value: tracking }]);
}
/** Test mode (CONFIRM_TEST_PHONE): the only number that may receive messages. */
export const testWaId = () => (config.whatsapp.testPhone ? toWaId(config.whatsapp.testPhone) : null);
/** Last safety net: in test mode nothing can reach a real customer. */
const recipient = (to: string) => {
  if (config.whatsapp.testPhone && !testWaId()) throw new Error("CONFIRM_TEST_PHONE isn't a valid mobile number");
  return testWaId() ?? to;
};

async function waTemplate(to: string, params: string[], orderId: string) {
  return dry() ? `dry-${Date.now()}` : sendConfirmationTemplate(recipient(to), params, orderId);
}
async function waText(to: string, text: string) {
  return dry() ? `dry-${Date.now()}` : sendText(recipient(to), text);
}

// ---------- template ----------

export function templateParams(o: FlowOrder): string[] {
  const items = o.lines.map((l) => `${l.quantity}× ${l.title}${l.variantTitle ? ` (${l.variantTitle})` : ""}`).join("، ");
  const a = o.address;
  const address = [a?.address1, a?.address2, a?.city, a?.province].filter(Boolean).join("، ");
  // Same order as the approved template: {{1}} first name, {{2}} items, {{3}} address, {{4}} total.
  return [
    o.firstName || o.customerName?.split(" ")[0] || "عميلنا",
    items.length > 500 ? `${items.slice(0, 497)}…` : items,
    address || "-",
    `${new Intl.NumberFormat("en-EG", { maximumFractionDigits: 2 }).format(o.total)} جنيه`,
  ];
}

// ---------- sending ----------

export async function sendForOrder(orderId: string, opts: { by: "auto" | "admin"; reminder?: boolean } = { by: "admin" }) {
  if (!whatsappConfigured() && !dry()) throw new Error("WhatsApp isn't connected yet.");
  const order = await getFlowOrder(orderId);
  if (!order) throw new Error("Order not found");
  if (order.cancelledAt) throw new Error(`${order.name} is cancelled`);
  if (order.confirmed === "true" || has(order, T.confirmed)) throw new Error(`${order.name} is already confirmed`);

  const record = (await getRecord(orderId)) ?? newRecord(order, null);
  const customerWaId = toWaId(order.phone);
  if (config.whatsapp.testPhone && !testWaId()) throw new Error(`CONFIRM_TEST_PHONE "${config.whatsapp.testPhone}" isn't a valid mobile number`);
  // In test mode the message (and the customer's side of the chat) is your test phone.
  const waId = customerWaId ? (testWaId() ?? customerWaId) : null;
  record.waId = waId;
  if (!waId) {
    record.status = "review";
    addEvent(record, "review", `No valid mobile number (${order.phone ?? "empty"})`, opts.by);
    await saveRecord(record);
    await tagAdd(orderId, [T.noPhone, T.needsReview]);
    throw new Error(`${order.name} has no valid mobile number`);
  }

  try {
    const id = await waTemplate(waId, templateParams(order), orderId);
    record.messageIds.push(id);
  } catch (e) {
    record.status = "failed";
    addEvent(record, "error", errText(e), opts.by);
    await saveRecord(record);
    throw e;
  }
  const now = new Date().toISOString();
  if (opts.reminder) record.reminderAt = now;
  else {
    record.sentAt = now;
    record.reminderAt = undefined;
    record.gaveUpAt = undefined;
  }
  record.status = "sent";
  addEvent(record, opts.reminder ? "reminder" : "sent", `${opts.reminder ? "Reminder" : "Confirmation"} sent to +${waId}${waId !== customerWaId ? ` (test mode; customer is +${customerWaId})` : ""}`, opts.by);
  await saveRecord(record);
  await tagAdd(orderId, [T.sent]);
  if (!opts.reminder) await tagRemove(orderId, [T.noReply, T.noPhone]);
  return { order: order.name, waId };
}

// ---------- replies ----------

async function findRecordFor(msg: InboundMessage, records: () => Promise<FlowRecord[]>) {
  const gid = msg.payload?.split("|")[1];
  if (gid?.startsWith("gid://shopify/Order/")) {
    const r = await getRecord(gid);
    if (r) return { record: r };
  }
  const all = await records();
  if (msg.contextId) {
    const r = all.find((x) => x.messageIds.includes(msg.contextId!));
    if (r) return { record: r };
  }
  const open = all.filter((x) => x.waId === msg.from && x.status !== "confirmed" && hours(x.sentAt) < 24 * 7);
  if (open.length === 1) return { record: open[0] };
  if (open.length > 1) return { ambiguous: open.map((x) => x.name) };
  const latest = all.filter((x) => x.waId === msg.from).sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? ""))[0];
  return latest ? { record: latest } : {};
}

/** Called by the WhatsApp webhook (after answering Meta). */
export async function handleWebhook(messages: InboundMessage[], statuses: StatusUpdate[]) {
  let cache: FlowRecord[] | null = null;
  const records = async () => (cache ??= await listRecords());

  for (const msg of messages) {
    try {
      const found = await findRecordFor(msg, records);
      if (!found.record) {
        await addUnmatched({
          id: msg.id,
          at: msg.at,
          from: msg.from,
          text: msg.text,
          reason: found.ambiguous ? "More than one open order for this number" : "No order found for this number",
          candidates: found.ambiguous ?? [],
        });
        continue;
      }
      // Re-read: another message in this batch may have changed it.
      const record = (await getRecord(found.record.orderId)) ?? found.record;
      if (record.replies.some((r) => r.id === msg.id)) continue; // duplicate delivery
      const c = classifyByRules(msg);
      record.replies.push({ id: msg.id, at: msg.at, kind: msg.kind, text: msg.text, payload: msg.payload, ...c });
      if (msg.kind !== "reaction") record.lastInboundAt = msg.at;
      addEvent(record, "reply", msg.text || msg.payload || "(empty)", "customer");
      await applyLabel(record, c, msg.id);
      cache = null;
    } catch (e) {
      console.error("[confirm] reply failed", msg.id, e);
    }
  }

  if (statuses.some((s) => s.status === "failed")) {
    const all = await records();
    for (const s of statuses.filter((x) => x.status === "failed")) {
      const r = all.find((x) => x.messageIds.includes(s.messageId));
      if (!r) continue;
      r.status = "failed";
      addEvent(r, "error", `WhatsApp could not deliver: ${s.error ?? "failed"}`);
      await saveRecord(r);
      await tagAdd(r.orderId, [T.needsReview]).catch(() => {});
    }
  }
}

async function applyLabel(record: FlowRecord, c: Classification, replyId: string) {
  if (c.label === "IGNORE") return saveRecord(record);

  if (record.status === "confirmed") {
    if (c.label === "CONFIRM") return saveRecord(record);
    record.attention = `Wrote after confirming: ${c.reason}`;
    addEvent(record, "review", record.attention);
    await saveRecord(record);
    await tagAdd(record.orderId, c.label === "CANCEL" ? [T.needsReview, T.wantsCancel] : [T.needsReview]);
    return;
  }

  if (c.label === "CONFIRM") return confirmOrder(record.orderId, "auto", record);

  record.status = "review";
  addEvent(record, "review", `${c.label}: ${c.reason}`);
  if (c.label === "CANCEL") {
    await tagAdd(record.orderId, [T.needsReview, T.wantsCancel]);
    if (record.waId && !record.thankedAt) {
      try {
        await waText(record.waId, config.confirmFlow.afterCancelMessage);
        record.thankedAt = new Date().toISOString();
        addEvent(record, "thanks", "Sent the cancel-received message");
      } catch (e) {
        addEvent(record, "error", errText(e));
      }
    }
  } else {
    await tagAdd(record.orderId, [T.needsReview]);
    const text = record.replies.find((r) => r.id === replyId)?.text ?? "";
    const s = c.source === "rule" ? await suggestWithClaude(text) : null;
    if (s) record.suggestion = { ...s, replyId };
  }
  await saveRecord(record);
}

// ---------- confirm / review / ship ----------

export async function confirmOrder(orderId: string, by: "auto" | "admin", existing?: FlowRecord) {
  const order = await getFlowOrder(orderId);
  if (!order) throw new Error("Order not found");
  if (order.cancelledAt) throw new Error(`${order.name} is cancelled`);
  const record = existing ?? (await getRecord(orderId)) ?? newRecord(order, toWaId(order.phone));

  await setConfirmedField(orderId);
  await tagAdd(orderId, [T.confirmed]);
  await tagRemove(orderId, [T.needsReview, T.noReply, T.wantsCancel]);
  record.status = "confirmed";
  record.attention = undefined;
  record.suggestion = undefined;
  addEvent(record, "confirmed", by === "auto" ? "Customer confirmed" : "Confirmed by admin", by);

  // Thank-you only inside WhatsApp's 24h window after the customer's last message.
  if (record.waId && hours(record.lastInboundAt) < 23.5 && !record.thankedAt) {
    try {
      await waText(record.waId, config.confirmFlow.afterConfirmMessage);
      record.thankedAt = new Date().toISOString();
      addEvent(record, "thanks", "Sent the thank-you message");
    } catch (e) {
      addEvent(record, "error", `Thank-you not sent: ${errText(e)}`);
    }
  }
  await saveRecord(record);

  if (config.qemmah.autoShip && !order.tracking && !has(order, T.shipped)) {
    await shipOrder(orderId, by, { order, record }).catch(() => {});
  }
  return { order: order.name };
}

export async function shipOrder(orderId: string, by: "auto" | "admin", pre?: { order: FlowOrder; record: FlowRecord }) {
  const order = pre?.order ?? (await getFlowOrder(orderId));
  if (!order) throw new Error("Order not found");
  const record = pre?.record ?? (await getRecord(orderId)) ?? newRecord(order, toWaId(order.phone));
  const confirmed = record.status === "confirmed" || order.confirmed === "true" || has(order, T.confirmed);
  if (!confirmed) throw new Error(`${order.name} isn't confirmed yet. Shipments are only created after a confirmation.`);
  if (order.tracking || record.shipment?.tracking) throw new Error(`${order.name} already has a shipment`);

  try {
    const { tracking } = await createQemmahShipment(order);
    await saveTracking(orderId, tracking, by, record);
    return { order: order.name, tracking };
  } catch (e) {
    record.shipment = { ...record.shipment, error: errText(e), at: new Date().toISOString() };
    addEvent(record, e instanceof QemmahNotConfigured ? "shipment" : "error", errText(e), by);
    await saveRecord(record);
    await tagAdd(orderId, [T.shipPending]);
    throw e;
  }
}

export async function saveTracking(orderId: string, tracking: string, by: "auto" | "admin", existing?: FlowRecord) {
  const value = tracking.trim();
  if (!value) throw new Error("Enter the tracking number");
  const record = existing ?? (await getRecord(orderId)) ?? newRecord({ id: orderId, name: `#${legacyIdOf(orderId)}` }, null);
  await setTrackingField(orderId, value);
  await tagAdd(orderId, [T.shipped]);
  await tagRemove(orderId, [T.shipPending]);
  record.shipment = { tracking: value, at: new Date().toISOString() };
  addEvent(record, "tracking", `El Qemmah shipment ${value}`, by);
  await saveRecord(record);
}

export async function markCancelRequest(orderId: string) {
  const order = await getFlowOrder(orderId);
  if (!order) throw new Error("Order not found");
  const record = (await getRecord(orderId)) ?? newRecord(order, toWaId(order.phone));
  record.status = "review";
  addEvent(record, "review", "Marked as cancel request (cancel it in Shopify yourself)", "admin");
  await saveRecord(record);
  await tagAdd(orderId, [T.needsReview, T.wantsCancel]);
}

export async function clearReview(orderId: string) {
  const order = await getFlowOrder(orderId);
  if (!order) throw new Error("Order not found");
  const record = (await getRecord(orderId)) ?? newRecord(order, toWaId(order.phone));
  if (record.status !== "confirmed") record.status = "sent";
  record.attention = undefined;
  record.suggestion = undefined;
  addEvent(record, "note", "Review cleared", "admin");
  await saveRecord(record);
  await tagRemove(orderId, [T.needsReview, T.wantsCancel, T.noReply, T.noPhone]);
}

// ---------- scheduled cycle ----------

/** Every few minutes: message new orders (when auto-send is on), one reminder, then give up. */
export async function runCycle() {
  const log: string[] = [];
  if (!whatsappConfigured() && !dry()) return { skipped: "WhatsApp not connected", log };
  const records = await listRecords();
  const byId = new Map(records.map((r) => [r.orderId, r]));

  if (config.whatsapp.autoSend) {
    const orders = await listFlowOrders(Math.ceil(config.confirmFlow.lookbackHours / 24) + 1);
    for (const o of orders) {
      if (hours(o.createdAt) > config.confirmFlow.lookbackHours) continue;
      if (o.fulfillmentStatus !== "UNFULFILLED" || o.confirmed === "true") continue;
      if ([T.sent, T.confirmed, T.noPhone, config.confirmation.sentTag].some((t) => has(o, t)) || byId.has(o.id)) continue;
      try {
        await sendForOrder(o.id, { by: "auto" });
        log.push(`sent ${o.name}`);
      } catch (e) {
        log.push(`${o.name}: ${errText(e)}`);
      }
    }
  }

  for (const r of records) {
    if (r.status !== "sent" || r.replies.some((x) => x.label !== "IGNORE")) continue;
    if (r.sentAt && !r.reminderAt && hours(r.sentAt) >= config.confirmFlow.reminderAfterHours && hours(r.sentAt) < config.confirmFlow.giveUpAfterHours) {
      try {
        await sendForOrder(r.orderId, { by: "auto", reminder: true });
        log.push(`reminded ${r.name}`);
      } catch (e) {
        log.push(`${r.name}: ${errText(e)}`);
      }
    } else if (r.sentAt && hours(r.sentAt) >= config.confirmFlow.giveUpAfterHours) {
      r.status = "no_reply";
      r.gaveUpAt = new Date().toISOString();
      addEvent(r, "review", `No reply after ${config.confirmFlow.giveUpAfterHours}h`);
      await saveRecord(r);
      await tagAdd(r.orderId, [T.noReply, T.needsReview]).catch(() => {});
      log.push(`no reply ${r.name}`);
    }
  }
  return { log };
}

// ---------- the Orders page ----------

export type Stage = "new" | "waiting" | "review" | "to_ship" | "shipped";

export type BoardItem = {
  orderId: string;
  legacyId: string;
  name: string;
  createdAt: string;
  stage: Stage;
  reviewReason: string | null;
  customerName: string | null;
  phone: string | null;
  waId: string | null;
  total: number;
  outstanding: number;
  financialStatus: string | null;
  fulfillmentStatus: string;
  items: string;
  address: string;
  zone: string | null;
  tracking: string | null;
  shipError: string | null;
  tags: string[];
  adminUrl: string;
  record: Pick<FlowRecord, "status" | "sentAt" | "reminderAt" | "lastInboundAt" | "replies" | "suggestion" | "events" | "attention"> | null;
};

function stageOf(o: FlowOrder, r: FlowRecord | undefined): { stage: Stage; reason: string | null } {
  const tracking = o.tracking || r?.shipment?.tracking;
  if (tracking || has(o, T.shipped) || o.fulfillmentStatus === "FULFILLED") return { stage: "shipped", reason: null };
  const confirmed = o.confirmed === "true" || has(o, T.confirmed) || r?.status === "confirmed";
  if (confirmed) return r?.attention ? { stage: "review", reason: r.attention } : { stage: "to_ship", reason: null };
  if (r?.status === "review" || r?.status === "no_reply" || r?.status === "failed" || o.confirmed === "false" || has(o, T.needsReview) || has(o, T.wantsCancel) || has(o, T.noReply) || has(o, T.noPhone)) {
    const last = [...(r?.events ?? [])].reverse().find((e) => e.kind === "review" || e.kind === "error");
    const reason =
      (has(o, T.wantsCancel) && "Customer wants to cancel") ||
      (r?.status === "no_reply" || has(o, T.noReply) ? "No reply" : null) ||
      (has(o, T.noPhone) ? "No valid phone number" : null) ||
      (o.confirmed === "false" ? "Marked not confirmed" : null) ||
      last?.text.replace(/^\[dry run\] /, "") ||
      "Needs review";
    return { stage: "review", reason };
  }
  if (r?.sentAt || has(o, T.sent) || has(o, config.confirmation.sentTag)) return { stage: "waiting", reason: null };
  return { stage: "new", reason: null };
}

export async function loadBoard(days = 14) {
  const [orders, records, unmatched, qemmah] = await Promise.all([listFlowOrders(days), listRecords(), listUnmatched(), getQemmahSettings()]);
  const byId = new Map(records.map((r) => [r.orderId, r]));
  const items: BoardItem[] = orders.map((o) => {
    const r = byId.get(o.id);
    const { stage, reason } = stageOf(o, r);
    const a = o.address;
    const zone = findZone(o, qemmah.zones);
    return {
      orderId: o.id,
      legacyId: o.legacyId,
      name: o.name,
      createdAt: o.createdAt,
      stage,
      reviewReason: reason,
      customerName: o.customerName,
      phone: o.phone,
      waId: toWaId(o.phone),
      total: o.total,
      outstanding: o.outstanding,
      financialStatus: o.financialStatus,
      fulfillmentStatus: o.fulfillmentStatus,
      items: o.lines.map((l) => `${l.quantity}× ${l.title}${l.variantTitle ? ` (${l.variantTitle})` : ""}`).join(", "),
      address: [a?.address1, a?.address2, a?.city, a?.province].filter(Boolean).join(", "),
      zone: zone?.label ?? null,
      tracking: o.tracking || r?.shipment?.tracking || null,
      shipError: r?.shipment?.tracking ? null : (r?.shipment?.error ?? null),
      tags: o.tags,
      adminUrl: adminOrderUrl(o.legacyId),
      record: r
        ? {
            status: r.status,
            sentAt: r.sentAt,
            reminderAt: r.reminderAt,
            lastInboundAt: r.lastInboundAt,
            replies: r.replies,
            suggestion: r.suggestion,
            events: r.events,
            attention: r.attention,
          }
        : null,
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    days,
    items,
    unmatched,
    qemmah,
    setup: {
      whatsapp: whatsappConfigured(),
      whatsappSecret: Boolean(config.whatsapp.appSecret),
      dryRun: dry(),
      testPhone: testWaId(),
      businessNumber: toWaId(config.whatsapp.businessNumber),
      autoSend: config.whatsapp.autoSend,
      template: `${config.whatsapp.templateName} (${config.whatsapp.templateLang})`,
      webhookUrl: config.appUrl ? `${config.appUrl}/api/webhooks/whatsapp` : "/api/webhooks/whatsapp",
      verifyToken: config.whatsapp.appSecret || process.env.WHATSAPP_VERIFY_TOKEN ? config.whatsapp.verifyToken : null,
      qemmah: qemmahConfigured(),
      autoShip: config.qemmah.autoShip,
      reminderHours: config.confirmFlow.reminderAfterHours,
      giveUpHours: config.confirmFlow.giveUpAfterHours,
      trackingUrl: config.qemmah.trackingUrl,
    },
  };
}

export type BoardData = Awaited<ReturnType<typeof loadBoard>>;
