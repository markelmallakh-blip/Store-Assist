import { randomUUID } from "node:crypto";
import { readJson, writeJson } from "@/lib/app-store";
import { companyPayer, listPurchases, teamMembers, todayCairo } from "@/lib/purchase-log";
import { adminOrderUrl } from "@/lib/shopify/client";
import { gql } from "@/lib/shopify/client";
import { addOrderTags } from "@/lib/shopify/mutations";

/**
 * Accounting: profit per order and for a period, and who owes whom.
 *
 * Profit of an order = product sales (Shopify subtotal after discounts)
 *   + shipping the customer paid − what the delivery cost
 *   − product cost (Shopify unit cost × quantity) − packaging − its share of the Meta ads.
 *
 * Balances (positive = Cupcairo owes the person, negative = the person holds Cupcairo's money):
 *   + purchases they paid that aren't settled, + expenses they paid (e.g. Meta ads on their card)
 *   − product subtotal of orders they delivered (they keep the shipping fee)
 *   − courier transfers they received (El Qemmah pays the collected cash to them)
 *   ± payments between people / Cupcairo.
 *
 * Everything is stored by Store Assist (app-store.ts); orders and product costs are read from Shopify.
 */

// ---------- stored data ----------

export type CostItem = { name: string; amount: number };
export type Deliverer = {
  /** The Shopify order tag, e.g. "Andy". */
  tag: string;
  /** Who it is in the accounts, e.g. "Andrew". */
  name: string;
  /** person: keeps the shipping fee, holds the product subtotal. courier: a company that transfers the cash later. */
  kind: "person" | "courier";
};

export type AccountingSettings = {
  /** Packaging and other costs added to every order. */
  packaging: CostItem[];
  deliverers: Deliverer[];
  /** Who receives each courier's transfers, by deliverer tag. */
  courierPayee: Record<string, string>;
  /** Delivered orders count toward balances from this date (YYYY-MM-DD); earlier ones are treated as settled. */
  settlementsFrom: string;
  /** The expense category shared equally across orders. */
  adsCategory: string;
};

export type Expense = { id: string; date: string; category: string; amount: number; paidBy: string; reference: string; note: string };
export type Payment = { id: string; date: string; from: string; to: string; amount: number; note: string };
export type CourierTransfer = {
  id: string;
  /** Deliverer tag of the courier, e.g. "Qemmah". */
  courier: string;
  date: string;
  receivedBy: string;
  reference: string;
  /** Net amount transferred. */
  amount: number;
  orders: { name: string; collected: number; fee: number }[];
};

type Book = { settings: AccountingSettings; expenses: Expense[]; payments: Payment[]; transfers: CourierTransfer[] };

const KEY = "accounting/book.json";

const DEFAULT_SETTINGS: AccountingSettings = {
  packaging: [
    { name: "Box", amount: 7.5 },
    { name: "Flyer", amount: 1 },
    { name: "Seal tape & foam", amount: 4 },
  ],
  deliverers: [
    { tag: "Qemmah", name: "El Qemmah", kind: "courier" },
    { tag: "Sharex", name: "Sharex", kind: "courier" },
    { tag: "Mark", name: "Mark", kind: "person" },
    { tag: "Andy", name: "Andrew", kind: "person" },
    { tag: "Amir", name: "Amir", kind: "person" },
  ],
  courierPayee: { Qemmah: "Mark", Sharex: "Mark" },
  settlementsFrom: "2026-10-01",
  adsCategory: "Meta ads",
};

async function readBook(): Promise<Book> {
  const b = await readJson<Partial<Book>>(KEY, {});
  return {
    settings: { ...DEFAULT_SETTINGS, ...(b.settings ?? {}) },
    expenses: b.expenses ?? [],
    payments: b.payments ?? [],
    transfers: b.transfers ?? [],
  };
}
const writeBook = (b: Book) => writeJson(KEY, b);

// ---------- validation ----------

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const round2 = (n: number) => Math.round(n * 100) / 100;
const text = (s: unknown, max = 200) => String(s ?? "").trim().slice(0, max);
function amountOf(n: unknown, label = "Amount") {
  const v = round2(Number(n));
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${label} must be more than 0.`);
  return v;
}
function dateOf(s: unknown) {
  if (!isDate(s) || s > todayCairo()) throw new Error("Choose a date that isn't in the future.");
  return s;
}

/** Everyone who can pay, hold or receive money. */
export async function parties() {
  const { settings } = await readBook();
  const people = settings.deliverers.filter((d) => d.kind === "person").map((d) => d.name);
  return [...new Set([companyPayer(), ...teamMembers(), ...people])];
}

async function checkParty(name: unknown) {
  const n = text(name, 60);
  if (!(await parties()).includes(n)) throw new Error(`Choose someone from the list (${(await parties()).join(", ")}).`);
  return n;
}

// ---------- edits ----------

export async function saveSettings(input: Partial<AccountingSettings>) {
  const book = await readBook();
  const s = { ...book.settings };
  if (input.packaging) {
    s.packaging = input.packaging
      .map((c) => ({ name: text(c.name, 60), amount: round2(Number(c.amount)) }))
      .filter((c) => c.name && Number.isFinite(c.amount) && c.amount >= 0);
  }
  if (input.deliverers) {
    s.deliverers = input.deliverers
      .map((d) => ({ tag: text(d.tag, 40), name: text(d.name, 60), kind: d.kind === "courier" ? ("courier" as const) : ("person" as const) }))
      .filter((d) => d.tag && d.name);
    if (new Set(s.deliverers.map((d) => d.tag.toLowerCase())).size !== s.deliverers.length) throw new Error("Each delivery tag can be used once.");
  }
  if (input.courierPayee) s.courierPayee = Object.fromEntries(Object.entries(input.courierPayee).map(([k, v]) => [text(k, 40), text(v, 60)]));
  if (input.settlementsFrom !== undefined) {
    if (!isDate(input.settlementsFrom)) throw new Error("Choose the date settlements start from.");
    s.settlementsFrom = input.settlementsFrom;
  }
  book.settings = s;
  await writeBook(book);
  return s;
}

export async function addExpense(input: Omit<Expense, "id">) {
  const book = await readBook();
  const e: Expense = {
    id: randomUUID(),
    date: dateOf(input.date),
    category: text(input.category, 60) || book.settings.adsCategory,
    amount: amountOf(input.amount),
    paidBy: await checkParty(input.paidBy),
    reference: text(input.reference, 80),
    note: text(input.note, 300),
  };
  if (e.reference && book.expenses.some((x) => x.reference === e.reference && x.category === e.category)) {
    throw new Error(`An expense with reference ${e.reference} is already recorded.`);
  }
  book.expenses.push(e);
  await writeBook(book);
  return e;
}

export async function addPayment(input: Omit<Payment, "id">) {
  const book = await readBook();
  const p: Payment = {
    id: randomUUID(),
    date: dateOf(input.date),
    from: await checkParty(input.from),
    to: await checkParty(input.to),
    amount: amountOf(input.amount),
    note: text(input.note, 300),
  };
  if (p.from === p.to) throw new Error("Choose two different people.");
  book.payments.push(p);
  await writeBook(book);
  return p;
}

export async function addTransfer(input: Omit<CourierTransfer, "id">) {
  const book = await readBook();
  const courier = book.settings.deliverers.find((d) => d.tag === input.courier && d.kind === "courier");
  if (!courier) throw new Error("Choose the courier company.");
  const orders = (input.orders ?? [])
    .map((o) => ({ name: normalizeName(o.name), collected: round2(Number(o.collected) || 0), fee: round2(Number(o.fee) || 0) }))
    .filter((o) => o.name);
  const settled = new Set(book.transfers.flatMap((t) => t.orders.map((o) => o.name)));
  const twice = orders.filter((o) => settled.has(o.name)).map((o) => o.name);
  if (twice.length) throw new Error(`Already in an earlier transfer: ${twice.join(", ")}`);
  const t: CourierTransfer = {
    id: randomUUID(),
    courier: courier.tag,
    date: dateOf(input.date),
    receivedBy: await checkParty(input.receivedBy || book.settings.courierPayee[courier.tag]),
    reference: text(input.reference, 80),
    amount: amountOf(input.amount ?? orders.reduce((s, o) => s + o.collected - o.fee, 0)),
    orders,
  };
  book.transfers.push(t);
  await writeBook(book);
  return t;
}

export async function deleteEntry(kind: "expense" | "payment" | "transfer", id: string) {
  const book = await readBook();
  const list = kind === "expense" ? book.expenses : kind === "payment" ? book.payments : book.transfers;
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) throw new Error("Not found. Refresh and try again.");
  list.splice(i, 1);
  await writeBook(book);
  return { ok: true };
}

/** Tag a shipped order with who delivered it. */
export async function setDeliverer(orderId: string, tag: string) {
  const { settings } = await readBook();
  if (!settings.deliverers.some((d) => d.tag === tag)) throw new Error("Choose who delivered it.");
  await addOrderTags(orderId, [tag]);
  return { ok: true };
}

const normalizeName = (s: unknown) => {
  const m = String(s ?? "").match(/\d{3,}/);
  return m ? `#${m[0]}` : "";
};

// ---------- Shopify orders ----------

const ORDERS = /* GraphQL */ `
  query AccountingOrders($cursor: String, $q: String!) {
    orders(first: 25, after: $cursor, query: $q, sortKey: CREATED_AT, reverse: true) {
      nodes {
        id
        legacyResourceId
        name
        createdAt
        cancelledAt
        tags
        displayFulfillmentStatus
        displayFinancialStatus
        customer { displayName }
        shippingAddress { name }
        currentSubtotalPriceSet { shopMoney { amount } }
        currentShippingPriceSet { shopMoney { amount } }
        currentTotalPriceSet { shopMoney { amount } }
        lineItems(first: 30) {
          nodes { title variantTitle currentQuantity variant { inventoryItem { unitCost { amount } } } }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

type RawOrder = {
  id: string;
  legacyResourceId: string;
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  tags: string[];
  displayFulfillmentStatus: string;
  displayFinancialStatus: string | null;
  customer: { displayName: string } | null;
  shippingAddress: { name: string | null } | null;
  currentSubtotalPriceSet: { shopMoney: { amount: string } };
  currentShippingPriceSet: { shopMoney: { amount: string } } | null;
  currentTotalPriceSet: { shopMoney: { amount: string } };
  lineItems: { nodes: { title: string; variantTitle: string | null; currentQuantity: number; variant: { inventoryItem: { unitCost: { amount: string } | null } } | null }[] };
};

const cairoDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(iso));
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function fetchOrders(from: string, to: string): Promise<RawOrder[]> {
  // Cairo is UTC+2/+3; widen by a day and filter on the Cairo date afterwards.
  const q = `created_at:>=${addDays(from, -1)} created_at:<=${addDays(to, 1)}`;
  const out: RawOrder[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 80; page++) {
    const data: { orders: { nodes: RawOrder[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(ORDERS, { cursor, q });
    out.push(...data.orders.nodes);
    if (!data.orders.pageInfo.hasNextPage) break;
    cursor = data.orders.pageInfo.endCursor;
  }
  return out.filter((o) => {
    const d = cairoDate(o.createdAt);
    return d >= from && d <= to;
  });
}

// ---------- the report ----------

export type OrderLine = { title: string; qty: number; unitCost: number | null };
export type OrderProfit = {
  id: string;
  name: string;
  url: string;
  date: string;
  customer: string | null;
  status: string;
  cancelled: boolean;
  deliveredBy: { tag: string; name: string; kind: "person" | "courier" } | null;
  /** Shipped without a delivery tag: ask who delivered it. */
  needsDeliverer: boolean;
  lines: OrderLine[];
  sales: number;
  shippingCharged: number;
  shippingCost: number;
  /** true when the courier's real fee is known from a transfer. */
  shippingCostKnown: boolean;
  productCost: number;
  missingCost: boolean;
  packaging: number;
  ads: number;
  profit: number;
};

export type Balance = {
  name: string;
  /** Positive: Cupcairo owes them. Negative: they hold Cupcairo's money. */
  balance: number;
  parts: { label: string; amount: number; count?: number }[];
};

const isShipped = (o: RawOrder) => ["FULFILLED", "PARTIALLY_FULFILLED"].includes(o.displayFulfillmentStatus);

/** Ad spend per day: each ad charge covers the days since the previous charge (the first one, the 30 days before it). */
function adsByDay(charges: Expense[]) {
  const byDay = new Map<string, number>();
  const sorted = [...charges].sort((a, b) => a.date.localeCompare(b.date));
  sorted.forEach((c, i) => {
    const start = i === 0 ? addDays(c.date, -29) : addDays(sorted[i - 1].date, 1);
    const days: string[] = [];
    for (let d = start; d <= c.date; d = addDays(d, 1)) days.push(d);
    if (!days.length) days.push(c.date);
    for (const d of days) byDay.set(d, (byDay.get(d) ?? 0) + c.amount / days.length);
  });
  return byDay;
}

export async function accountingReport(from: string, to: string) {
  if (!isDate(from) || !isDate(to) || from > to) throw new Error("Choose a valid date range.");
  const book = await readBook();
  const { settings } = book;
  const settleFrom = settings.settlementsFrom;
  const today = todayCairo();

  // One fetch covers both the period and the settlements.
  const fetchFrom = from < settleFrom ? from : settleFrom;
  const fetchTo = to > today ? to : today;
  const [orders, purchases] = await Promise.all([fetchOrders(fetchFrom, fetchTo), listPurchases()]);

  const tagged = (o: RawOrder) => settings.deliverers.find((d) => o.tags.some((t) => t.toLowerCase() === d.tag.toLowerCase())) ?? null;
  const transferOf = new Map<string, { t: CourierTransfer; fee: number; collected: number }>();
  for (const t of book.transfers) for (const o of t.orders) transferOf.set(o.name, { t, fee: o.fee, collected: o.collected });

  const packagingPerOrder = round2(settings.packaging.reduce((s, c) => s + c.amount, 0));

  const build = (o: RawOrder): Omit<OrderProfit, "ads" | "profit"> => {
    const d = tagged(o);
    const sales = Number(o.currentSubtotalPriceSet.shopMoney.amount);
    const shippingCharged = Number(o.currentShippingPriceSet?.shopMoney.amount ?? 0);
    const lines = o.lineItems.nodes
      .filter((l) => l.currentQuantity > 0)
      .map((l) => ({
        title: l.variantTitle && l.variantTitle !== "Default Title" ? `${l.title} · ${l.variantTitle}` : l.title,
        qty: l.currentQuantity,
        unitCost: l.variant?.inventoryItem.unitCost ? Number(l.variant.inventoryItem.unitCost.amount) : null,
      }));
    const settled = transferOf.get(o.name);
    const cancelled = Boolean(o.cancelledAt);
    return {
      id: o.id,
      name: o.name,
      url: adminOrderUrl(o.legacyResourceId),
      date: cairoDate(o.createdAt),
      customer: o.customer?.displayName ?? o.shippingAddress?.name ?? null,
      status: cancelled ? "Cancelled" : isShipped(o) ? "Shipped" : "Not shipped",
      cancelled,
      deliveredBy: d,
      needsDeliverer: !cancelled && isShipped(o) && !d,
      lines,
      sales,
      shippingCharged,
      // A person keeps the shipping fee; a courier's real fee comes with its transfer.
      shippingCost: cancelled ? 0 : settled && d?.kind === "courier" ? settled.fee : shippingCharged,
      shippingCostKnown: Boolean(settled) || d?.kind === "person",
      productCost: cancelled ? 0 : round2(lines.reduce((s, l) => s + (l.unitCost ?? 0) * l.qty, 0)),
      missingCost: lines.some((l) => l.unitCost == null),
      packaging: cancelled ? 0 : packagingPerOrder,
    };
  };

  // ----- profit for the period -----
  const inRange = orders.filter((o) => {
    const d = cairoDate(o.createdAt);
    return d >= from && d <= to;
  });
  const counted = inRange.filter((o) => !o.cancelledAt);
  const adCharges = book.expenses.filter((e) => e.category === settings.adsCategory);
  const adDays = adsByDay(adCharges);
  let adsInRange = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) adsInRange += adDays.get(d) ?? 0;
  adsInRange = round2(adsInRange);
  const adsPerOrder = counted.length ? adsInRange / counted.length : 0;

  const rows: OrderProfit[] = inRange.map((o) => {
    const b = build(o);
    const ads = b.cancelled ? 0 : round2(adsPerOrder);
    const profit = b.cancelled ? 0 : round2(b.sales + b.shippingCharged - b.shippingCost - b.productCost - b.packaging - ads);
    return { ...b, ads, profit };
  });

  const live = rows.filter((r) => !r.cancelled);
  const sum = (f: (r: OrderProfit) => number) => round2(live.reduce((s, r) => s + f(r), 0));
  const otherExpenses = book.expenses.filter((e) => e.category !== settings.adsCategory && e.date >= from && e.date <= to);
  const otherByCategory = new Map<string, number>();
  for (const e of otherExpenses) otherByCategory.set(e.category, round2((otherByCategory.get(e.category) ?? 0) + e.amount));
  const orderProfit = sum((r) => r.sales + r.shippingCharged - r.shippingCost - r.productCost - r.packaging);
  const others = round2(otherExpenses.reduce((s, e) => s + e.amount, 0));

  const summary = {
    orders: live.length,
    cancelled: rows.length - live.length,
    sales: sum((r) => r.sales),
    shippingCharged: sum((r) => r.shippingCharged),
    shippingCost: sum((r) => r.shippingCost),
    productCost: sum((r) => r.productCost),
    packaging: sum((r) => r.packaging),
    packagingItems: settings.packaging.map((c) => ({ name: c.name, amount: round2(c.amount * live.length) })),
    ads: adsInRange,
    adsPerOrder: round2(adsPerOrder),
    otherExpenses: [...otherByCategory].map(([category, amount]) => ({ category, amount })),
    netProfit: round2(orderProfit - adsInRange - others),
    missingCost: live.filter((r) => r.missingCost).length,
    estimatedShipping: live.filter((r) => !r.shippingCostKnown).length,
  };

  // ----- balances (all time from settlementsFrom) -----
  const company = companyPayer();
  const names = await parties();
  const balances = new Map<string, Balance>(names.filter((n) => n !== company).map((n) => [n, { name: n, balance: 0, parts: [] }]));
  const add = (name: string, label: string, amount: number, count?: number) => {
    if (name === company || !amount) return;
    const b = balances.get(name) ?? { name, balance: 0, parts: [] };
    const part = b.parts.find((p) => p.label === label);
    if (part) {
      part.amount = round2(part.amount + amount);
      if (count) part.count = (part.count ?? 0) + count;
    } else b.parts.push({ label, amount: round2(amount), count });
    b.balance = round2(b.balance + amount);
    balances.set(name, b);
  };

  for (const p of purchases) if (p.paidBy !== company && !p.settledOn) add(p.paidBy, "Purchases they paid", p.total, 1);
  for (const e of book.expenses) add(e.paidBy, `${e.category} they paid`, e.amount, 1);

  const settleOrders = orders.filter((o) => cairoDate(o.createdAt) >= settleFrom && !o.cancelledAt);
  const withCourier = new Map<string, { name: string; amount: number; count: number }>();
  for (const o of settleOrders) {
    const d = tagged(o);
    if (!d) continue;
    if (d.kind === "person") add(d.name, "Orders they delivered (products only)", -Number(o.currentSubtotalPriceSet.shopMoney.amount), 1);
    else if (!transferOf.has(o.name)) {
      const c = withCourier.get(d.tag) ?? { name: d.name, amount: 0, count: 0 };
      c.amount = round2(c.amount + Number(o.currentTotalPriceSet.shopMoney.amount) - Number(o.currentShippingPriceSet?.shopMoney.amount ?? 0));
      c.count += 1;
      withCourier.set(d.tag, c);
    }
  }
  for (const t of book.transfers) {
    const courier = settings.deliverers.find((d) => d.tag === t.courier)?.name ?? t.courier;
    add(t.receivedBy, `${courier} transfers they received`, -t.amount, 1);
  }
  for (const p of book.payments) {
    add(p.from, "Payments they made", p.amount, 1);
    add(p.to, "Payments they received", -p.amount, 1);
  }

  const unassigned = settleOrders
    .filter((o) => isShipped(o) && !tagged(o))
    .map((o) => ({ id: o.id, name: o.name, url: adminOrderUrl(o.legacyResourceId), date: cairoDate(o.createdAt), customer: o.customer?.displayName ?? o.shippingAddress?.name ?? null, total: Number(o.currentTotalPriceSet.shopMoney.amount) }));

  // Courier orders not yet in a transfer, for the transfer form.
  const awaitingTransfer = settleOrders
    .filter((o) => tagged(o)?.kind === "courier" && !transferOf.has(o.name))
    .map((o) => ({
      name: o.name,
      courier: tagged(o)!.tag,
      date: cairoDate(o.createdAt),
      collected: Number(o.currentTotalPriceSet.shopMoney.amount),
      shipping: Number(o.currentShippingPriceSet?.shopMoney.amount ?? 0),
    }));

  return {
    from,
    to,
    today,
    settings,
    parties: names,
    company,
    summary,
    orders: rows,
    balances: [...balances.values()].filter((b) => b.parts.length).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)),
    withCourier: [...withCourier.entries()].map(([tag, c]) => ({ tag, ...c, payee: settings.courierPayee[tag] ?? null })),
    unassigned,
    awaitingTransfer,
    expenses: [...book.expenses].sort((a, b) => b.date.localeCompare(a.date)),
    payments: [...book.payments].sort((a, b) => b.date.localeCompare(a.date)),
    transfers: [...book.transfers].sort((a, b) => b.date.localeCompare(a.date)),
  };
}

export type AccountingReport = Awaited<ReturnType<typeof accountingReport>>;
