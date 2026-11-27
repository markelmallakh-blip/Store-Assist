import { randomUUID } from "node:crypto";
import { deleteKey, readFileBlob, readJson, writeFileBlob, writeJson } from "@/lib/app-store";

/**
 * Purchase history, stored by Store Assist itself (see app-store.ts), not in Shopify.
 * Receipt photos are stored alongside and served by /api/purchases/receipt.
 *
 * A purchase paid by a team member (not the company) is money Cupcairo owes them until it's settled.
 */

export type PurchaseItem = { variantId: string; name: string; qty: number; unitCost: number | null };

export type PurchaseRecord = {
  id: string;
  /** YYYY-MM-DD (Cairo) */
  purchasedOn: string;
  paidBy: string;
  total: number;
  items: PurchaseItem[];
  note: string;
  receiptUrl: string | null;
  receiptFileId: string | null;
  /** YYYY-MM-DD when Cupcairo paid the person back; null = still owed (or paid by the company). */
  settledOn: string | null;
  updatedAt: string;
};

const LOG_KEY = "purchases.json";
const receiptKey = (id: string) => `receipts/${id}.jpg`;

export const companyPayer = () => process.env.COMPANY_PAYER || "Cupcairo";
export const teamMembers = () =>
  (process.env.TEAM_MEMBERS || "Mark,Michael,Andrew")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
export const payers = () => [companyPayer(), ...teamMembers()];

/** Today's date in Cairo as YYYY-MM-DD. */
export const todayCairo = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

type StoredPurchase = Omit<PurchaseRecord, "receiptUrl">;

const toRecord = (p: StoredPurchase): PurchaseRecord => ({
  ...p,
  receiptUrl: p.receiptFileId ? `/api/purchases/receipt?id=${encodeURIComponent(p.id)}` : null,
});

const readAll = () => readJson<StoredPurchase[]>(LOG_KEY, []);
const writeAll = (list: StoredPurchase[]) => writeJson(LOG_KEY, list);

/** Every purchase ever recorded, newest first. */
export async function listPurchases(): Promise<PurchaseRecord[]> {
  return sortNewest((await readAll()).map(toRecord));
}

const sortNewest = (list: PurchaseRecord[]) =>
  [...list].sort((a, b) => b.purchasedOn.localeCompare(a.purchasedOn) || b.updatedAt.localeCompare(a.updatedAt));

/** The receipt photo (JPEG) for a purchase, or null. */
export async function getReceipt(id: string): Promise<ArrayBuffer | null> {
  const p = (await readAll()).find((x) => x.id === id);
  return p?.receiptFileId ? readFileBlob(p.receiptFileId) : null;
}

export type NewPurchase = {
  purchasedOn: string;
  paidBy: string;
  total: number;
  items: PurchaseItem[];
  note: string;
  receipt: { data: string } | null;
};

/** Validate the purchase header before anything is written. */
export function validateNewPurchase(p: NewPurchase) {
  if (!payers().includes(p.paidBy)) throw new Error(`Choose who paid (${payers().join(", ")}).`);
  if (!isDate(p.purchasedOn) || p.purchasedOn > todayCairo()) throw new Error("Purchase date can't be in the future.");
  if (!(p.total >= 0)) throw new Error("Total paid must be a number.");
  if (p.paidBy !== companyPayer() && !(p.total > 0)) throw new Error(`Enter the total ${p.paidBy} paid, so it can be settled later.`);
}

export async function recordPurchase(p: NewPurchase): Promise<{ id: string; receiptSaved: boolean; receiptError?: string }> {
  const id = `purchase-${p.purchasedOn}-${randomUUID().slice(0, 8)}`;
  let receiptFileId: string | null = null;
  let receiptError: string | undefined;
  if (p.receipt) {
    try {
      await writeFileBlob(receiptKey(id), Buffer.from(p.receipt.data, "base64"));
      receiptFileId = receiptKey(id);
    } catch (e) {
      receiptError = e instanceof Error ? e.message : String(e);
    }
  }
  const rec: StoredPurchase = {
    id,
    purchasedOn: p.purchasedOn,
    paidBy: p.paidBy,
    total: p.total,
    items: p.items,
    note: p.note,
    receiptFileId,
    settledOn: null,
    updatedAt: new Date().toISOString(),
  };
  await writeAll([rec, ...(await readAll())]);
  return { id, receiptSaved: Boolean(receiptFileId), receiptError };
}

/**
 * Mark purchases as paid back. The date must be between the (latest) purchase date and today.
 * Pass settledOn = null to undo.
 */
export async function settlePurchases(ids: string[], settledOn: string | null) {
  if (!ids.length) throw new Error("Nothing to settle");
  const all = await listPurchases();
  const chosen = ids.map((id) => all.find((p) => p.id === id));
  if (chosen.some((p) => !p)) throw new Error("Purchase not found. Refresh and try again.");
  const list = chosen as PurchaseRecord[];
  if (list.some((p) => p.paidBy === companyPayer())) throw new Error(`Purchases paid by ${companyPayer()} don't need settling.`);

  if (settledOn !== null) {
    const earliest = list.reduce((m, p) => (p.purchasedOn > m ? p.purchasedOn : m), "0000-00-00");
    if (!isDate(settledOn)) throw new Error("Choose the settlement date.");
    if (settledOn < earliest) throw new Error(`Settlement date can't be before the purchase date (${earliest}).`);
    if (settledOn > todayCairo()) throw new Error("Settlement date can't be in the future.");
  }

  const now = new Date().toISOString();
  await writeAll((await readAll()).map((p) => (ids.includes(p.id) ? { ...p, settledOn, updatedAt: now } : p)));
  return { settled: ids.length };
}

export type Settlement = { person: string; owed: number; purchases: PurchaseRecord[] };

/** Money Cupcairo owes each team member (newest purchases first), plus everything already settled. */
export function buildSettlements(purchases: PurchaseRecord[]) {
  const company = companyPayer();
  const people = new Map<string, Settlement>();
  for (const name of teamMembers()) people.set(name, { person: name, owed: 0, purchases: [] });
  for (const p of purchases) {
    if (p.paidBy === company || p.settledOn) continue;
    const s = people.get(p.paidBy) ?? { person: p.paidBy, owed: 0, purchases: [] };
    s.owed += p.total;
    s.purchases.push(p);
    people.set(p.paidBy, s);
  }
  for (const s of people.values()) s.purchases.sort((a, b) => b.purchasedOn.localeCompare(a.purchasedOn));
  return {
    open: [...people.values()].filter((s) => s.purchases.length).sort((a, b) => b.owed - a.owed),
    settled: purchases
      .filter((p) => p.paidBy !== company && p.settledOn)
      .sort((a, b) => b.settledOn!.localeCompare(a.settledOn!) || b.purchasedOn.localeCompare(a.purchasedOn)),
    today: todayCairo(),
  };
}

export type PurchasePatch = {
  purchasedOn: string;
  paidBy: string;
  total: number;
  note: string;
  items: PurchaseItem[];
  settledOn: string | null;
};

/** Edit a purchase. Settlement rules still apply (date between purchase date and today). */
export async function updatePurchase(id: string, patch: PurchasePatch) {
  validateNewPurchase({ ...patch, receipt: null });
  if (!patch.items.length) throw new Error("A purchase needs at least one item. Delete it instead.");
  const settledOn = patch.paidBy === companyPayer() ? null : patch.settledOn;
  if (settledOn !== null) {
    if (!isDate(settledOn)) throw new Error("Choose the settlement date.");
    if (settledOn < patch.purchasedOn) throw new Error(`Settlement date can't be before the purchase date (${patch.purchasedOn}).`);
    if (settledOn > todayCairo()) throw new Error("Settlement date can't be in the future.");
  }
  const list = await readAll();
  if (!list.some((p) => p.id === id)) throw new Error("Purchase not found. Refresh and try again.");
  await writeAll(list.map((p) => (p.id === id ? { ...p, ...patch, settledOn, updatedAt: new Date().toISOString() } : p)));
}

/** Delete a purchase record (and its receipt photo). */
export async function deletePurchase(record: PurchaseRecord) {
  await writeAll((await readAll()).filter((p) => p.id !== record.id));
  if (record.receiptFileId) await deleteKey(record.receiptFileId).catch((e) => console.error("receipt delete failed", e));
}
