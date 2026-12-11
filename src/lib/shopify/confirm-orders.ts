import { config } from "@/lib/config";
import { assertNoUserErrors, gql } from "./client";

/** Everything the confirmation + shipping flow needs to know about one order. */
export type FlowOrder = {
  id: string;
  legacyId: string;
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  tags: string[];
  financialStatus: string | null;
  fulfillmentStatus: string;
  total: number;
  /** What the courier must collect (0 when already paid). */
  outstanding: number;
  currency: string;
  firstName: string | null;
  customerName: string | null;
  phone: string | null;
  address: {
    name: string | null;
    address1: string | null;
    address2: string | null;
    city: string | null;
    province: string | null;
    zip: string | null;
    phone: string | null;
  } | null;
  note: string | null;
  confirmed: string | null;
  tracking: string | null;
  lines: { title: string; variantTitle: string | null; sku: string | null; quantity: number; grams: number | null }[];
};

const FIELDS = /* GraphQL */ `
  id
  legacyResourceId
  name
  createdAt
  cancelledAt
  tags
  note
  phone
  displayFinancialStatus
  displayFulfillmentStatus
  totalPriceSet { shopMoney { amount currencyCode } }
  totalOutstandingSet { shopMoney { amount } }
  customer { firstName displayName }
  shippingAddress { firstName name address1 address2 city province zip phone }
  confirmed: metafield(namespace: "${config.confirmation.namespace}", key: "${config.confirmation.key}") { value }
  tracking: metafield(namespace: "${config.confirmFlow.trackingMetafield.namespace}", key: "${config.confirmFlow.trackingMetafield.key}") { value }
  lineItems(first: 100) {
    nodes { title variantTitle sku currentQuantity variant { inventoryItem { measurement { weight { value unit } } } } }
  }
`;

type Raw = {
  id: string;
  legacyResourceId: string;
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  tags: string[];
  note: string | null;
  phone: string | null;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  totalOutstandingSet?: { shopMoney: { amount: string } } | null;
  customer?: { firstName: string | null; displayName: string | null } | null;
  shippingAddress?: {
    firstName: string | null;
    name: string | null;
    address1: string | null;
    address2: string | null;
    city: string | null;
    province: string | null;
    zip: string | null;
    phone: string | null;
  } | null;
  confirmed: { value: string } | null;
  tracking: { value: string } | null;
  lineItems: {
    nodes: {
      title: string;
      variantTitle: string | null;
      sku: string | null;
      currentQuantity: number;
      variant: { inventoryItem: { measurement: { weight: { value: number; unit: string } | null } | null } | null } | null;
    }[];
  };
};

const toGrams = (w: { value: number; unit: string } | null | undefined) => {
  if (!w) return null;
  const f: Record<string, number> = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.35, POUNDS: 453.6 };
  return Math.round(w.value * (f[w.unit] ?? 1));
};

function toFlowOrder(o: Raw): FlowOrder {
  const a = o.shippingAddress ?? null;
  return {
    id: o.id,
    legacyId: o.legacyResourceId,
    name: o.name,
    createdAt: o.createdAt,
    cancelledAt: o.cancelledAt,
    tags: o.tags,
    financialStatus: o.displayFinancialStatus,
    fulfillmentStatus: o.displayFulfillmentStatus,
    total: Number(o.totalPriceSet.shopMoney.amount),
    outstanding: Number(o.totalOutstandingSet?.shopMoney.amount ?? o.totalPriceSet.shopMoney.amount),
    currency: o.totalPriceSet.shopMoney.currencyCode,
    firstName: a?.firstName || o.customer?.firstName || null,
    customerName: o.customer?.displayName || a?.name || null,
    phone: a?.phone || o.phone || null,
    address: a
      ? { name: a.name, address1: a.address1, address2: a.address2, city: a.city, province: a.province, zip: a.zip, phone: a.phone }
      : null,
    note: o.note,
    confirmed: o.confirmed?.value ?? null,
    tracking: o.tracking?.value ?? null,
    lines: o.lineItems.nodes
      .filter((l) => l.currentQuantity > 0)
      .map((l) => ({
        title: l.title,
        variantTitle: l.variantTitle,
        sku: l.sku,
        quantity: l.currentQuantity,
        grams: toGrams(l.variant?.inventoryItem?.measurement?.weight),
      })),
  };
}

export async function getFlowOrder(id: string): Promise<FlowOrder | null> {
  const data: { order: Raw | null } = await gql(`query FlowOrder($id: ID!) { order(id: $id) { ${FIELDS} } }`, { id }, { allowPartial: true });
  return data.order ? toFlowOrder(data.order) : null;
}

/** Orders created in the last `days` days, newest first (cancelled ones left out). */
export async function listFlowOrders(days: number): Promise<FlowOrder[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const out: FlowOrder[] = [];
  let cursor: string | null = null;
  do {
    const data: { orders: { nodes: (Raw | null)[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(
      `query FlowOrders($cursor: String, $q: String!) {
        orders(first: 50, after: $cursor, query: $q, sortKey: CREATED_AT, reverse: true) {
          nodes { ${FIELDS} }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { cursor, q: `created_at:>=${since}` },
      { allowPartial: true },
    );
    for (const n of data.orders.nodes) if (n) out.push(toFlowOrder(n));
    cursor = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null;
  } while (cursor && out.length < 500);
  return out.filter((o) => !o.cancelledAt);
}

export async function removeOrderTags(orderId: string, tags: string[]) {
  if (!tags.length) return;
  const data: { tagsRemove: { userErrors: { field: string[] | null; message: string }[] } } = await gql(
    `mutation RemoveTags($id: ID!, $tags: [String!]!) { tagsRemove(id: $id, tags: $tags) { node { id } userErrors { field message } } }`,
    { id: orderId, tags },
  );
  assertNoUserErrors("tagsRemove", data.tagsRemove.userErrors);
}
