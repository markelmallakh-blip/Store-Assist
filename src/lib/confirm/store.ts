import type { ShipmentDraft } from "./shipment-draft";
import { config } from "@/lib/config";
import { listKeys, readJson, writeJson } from "@/lib/app-store";
import type { Classification } from "./classify";

/** What the confirmation flow remembers about one order (Netlify Blobs; `.data/` locally). */

export type FlowEvent = {
  at: string;
  kind: "sent" | "reminder" | "reply" | "confirmed" | "review" | "thanks" | "shipment" | "tracking" | "error" | "status" | "note";
  text: string;
  by: "auto" | "admin" | "customer";
};

export type FlowReply = {
  id: string;
  at: string;
  kind: string;
  text: string;
  payload: string | null;
  label: Classification["label"];
  source: Classification["source"];
  reason: string;
};

export type FlowRecord = {
  orderId: string;
  legacyId: string;
  name: string;
  waId: string | null;
  status: "sent" | "confirmed" | "review" | "no_reply" | "failed";
  messageIds: string[];
  sentAt?: string;
  reminderAt?: string;
  gaveUpAt?: string;
  lastInboundAt?: string;
  thankedAt?: string;
  replies: FlowReply[];
  /** Claude's reading of the latest unclear reply (shown to the admin, never acted on alone). */
  suggestion?: Classification & { replyId: string };
  /** Something after confirmation needs a look (e.g. a cancel request after confirming). */
  attention?: string;
  shipment?: { tracking?: string; at?: string; error?: string; draft?: ShipmentDraft; approvedAt?: string };
  events: FlowEvent[];
};

/** Dry-run records live apart from real ones, so switching dry run off starts clean. */
const prefix = () => (config.whatsapp.dryRun ? "confirm-dry/order/" : "confirm/order/");
const key = (legacyId: string) => `${prefix()}${legacyId}.json`;
export const legacyIdOf = (gid: string) => gid.split("/").pop() ?? gid;

export async function getRecord(orderId: string): Promise<FlowRecord | null> {
  return readJson<FlowRecord | null>(key(legacyIdOf(orderId)), null);
}

export async function saveRecord(r: FlowRecord) {
  r.events = r.events.slice(-60);
  r.replies = r.replies.slice(-30);
  await writeJson(key(r.legacyId), r);
}

export function newRecord(order: { id: string; name: string }, waId: string | null): FlowRecord {
  return { orderId: order.id, legacyId: legacyIdOf(order.id), name: order.name, waId, status: "sent", messageIds: [], replies: [], events: [] };
}

export function addEvent(r: FlowRecord, kind: FlowEvent["kind"], text: string, by: FlowEvent["by"] = "auto") {
  r.events.push({ at: new Date().toISOString(), kind, text: config.whatsapp.dryRun && by !== "customer" ? `[dry run] ${text}` : text, by });
}

export async function listRecords(): Promise<FlowRecord[]> {
  const keys = await listKeys(prefix());
  const out = await Promise.all(keys.map((k) => readJson<FlowRecord | null>(k, null)));
  return out.filter((r): r is FlowRecord => Boolean(r));
}

/** Replies that couldn't be tied to an order. */
export type Unmatched = { id: string; at: string; from: string; text: string; reason: string; candidates: string[] };
const unmatchedKey = () => (config.whatsapp.dryRun ? "confirm-dry/unmatched.json" : "confirm/unmatched.json");

export async function listUnmatched() {
  return readJson<Unmatched[]>(unmatchedKey(), []);
}
export async function addUnmatched(u: Unmatched) {
  const list = await listUnmatched();
  if (list.some((x) => x.id === u.id)) return;
  await writeJson(unmatchedKey(), [u, ...list].slice(0, 50));
}
export async function dismissUnmatched(id: string) {
  await writeJson(unmatchedKey(), (await listUnmatched()).filter((u) => u.id !== id));
}
