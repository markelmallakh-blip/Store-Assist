import { config } from "@/lib/config";
import { readJson, writeJson } from "@/lib/app-store";
import type { FlowOrder } from "@/lib/shopify/confirm-orders";

/**
 * El Qemmah Express (القمة الإماراتية اكسبريس) on the Accurate logistics system.
 * CupCairo = customer code 993, branch Maadi, type MERCHANT.
 *
 * The payload mapping below follows the "create shipment" form in their dashboard. The HTTP call is
 * NOT finished: the exact SaveShipment mutation, auth header and response field need El Qemmah's API
 * docs and token. Until QEMMAH_ADAPTER_READY=1 every confirmed order is tagged ship-pending and the
 * admin can enter the tracking number by hand on the Orders page.
 */

export class QemmahNotConfigured extends Error {
  constructor() {
    super("El Qemmah API isn't connected yet (waiting for their API token and docs). The order is marked ship-pending.");
  }
}

/** Shopify city/province text → El Qemmah zone and subzone ids. Edited on the Orders page. */
export type ZoneRule = { match: string; zoneId: string; subzoneId: string; label: string };
export type ShippingDefaults = {
  /** نوع الطلب */ shipmentTypeCode: string;
  /** الخدمة */ serviceId: string;
  /** نوع السعر */ priceTypeCode: string;
  /** نوع الدفع: COLC = واجبة التحصيل (COD) */ paymentTypeCode: string;
  /** امكانية فتح الطرد */ openable: boolean;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  description: string;
  sender: { name: string; mobile: string; address: string; zoneId: string; subzoneId: string };
};

const SETTINGS_KEY = "confirm/qemmah-settings.json";

export type QemmahSettings = { defaults: ShippingDefaults; zones: ZoneRule[] };

const EMPTY: QemmahSettings = {
  defaults: {
    shipmentTypeCode: "",
    serviceId: "",
    priceTypeCode: "",
    paymentTypeCode: "COLC",
    openable: false,
    weightKg: 1,
    lengthCm: 20,
    widthCm: 15,
    heightCm: 10,
    description: "Coffee",
    sender: { name: "Cup Cairo", mobile: "", address: "", zoneId: "", subzoneId: "" },
  },
  zones: [],
};

export async function getQemmahSettings(): Promise<QemmahSettings> {
  const s = await readJson<Partial<QemmahSettings>>(SETTINGS_KEY, {});
  return {
    defaults: { ...EMPTY.defaults, ...s.defaults, sender: { ...EMPTY.defaults.sender, ...s.defaults?.sender } },
    zones: s.zones ?? [],
  };
}

export async function saveQemmahSettings(s: QemmahSettings) {
  await writeJson(SETTINGS_KEY, s);
}

const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();

/** First rule whose `match` text appears in the order's city, province or address. */
export function findZone(order: FlowOrder, zones: ZoneRule[]): ZoneRule | null {
  const hay = norm([order.address?.city, order.address?.province, order.address?.address2, order.address?.address1].join(" | "));
  return zones.find((z) => z.match.split(",").some((m) => norm(m) && hay.includes(norm(m)))) ?? null;
}

/** Build the shipment input from the order. Throws with a readable reason when something is missing. */
export function buildShipmentInput(order: FlowOrder, s: QemmahSettings) {
  const zone = findZone(order, s.zones);
  if (!zone) throw new Error(`No El Qemmah zone matches "${order.address?.city ?? ""} / ${order.address?.province ?? ""}". Add it under Shipping zones.`);
  const d = s.defaults;
  const grams = order.lines.reduce((sum, l) => sum + (l.grams ?? 0) * l.quantity, 0);
  const pieces = order.lines.reduce((sum, l) => sum + l.quantity, 0);
  const a = order.address;
  return {
    // Field names are our best reading of the dashboard form; rename to match SaveShipment once the docs arrive.
    date: new Date().toISOString().slice(0, 10),
    refNumber: order.name.replace(/^#/, ""), // الرقم المرجعي = Shopify order number
    typeCode: d.shipmentTypeCode,
    serviceId: d.serviceId,
    priceTypeCode: d.priceTypeCode,
    paymentTypeCode: d.paymentTypeCode,
    openableCode: d.openable ? "Y" : "N",
    description: order.lines.map((l) => `${l.quantity}x ${l.title}`).join(", ").slice(0, 250) || d.description,
    weight: grams ? Math.max(0.5, Math.round(grams / 100) / 10) : d.weightKg,
    length: d.lengthCm,
    width: d.widthCm,
    height: d.heightCm,
    piecesCount: Math.max(1, pieces),
    packageValue: order.total, // قيمة الطرد
    amount: order.outstanding, // المبلغ المطلوب تحصيله
    notes: order.note?.slice(0, 250) ?? "",
    senderName: d.sender.name,
    senderMobile: d.sender.mobile,
    senderAddress: d.sender.address,
    senderZoneId: d.sender.zoneId,
    senderSubzoneId: d.sender.subzoneId,
    recipientName: a?.name ?? order.customerName ?? "",
    recipientMobile: (a?.phone ?? order.phone ?? "").replace(/\s+/g, ""),
    recipientAddress: [a?.address1, a?.address2].filter(Boolean).join(", "),
    recipientZoneId: zone.zoneId,
    recipientSubzoneId: zone.subzoneId,
  };
}

export type ShipmentResult = { tracking: string; raw?: unknown };

export async function createQemmahShipment(order: FlowOrder): Promise<ShipmentResult> {
  const settings = await getQemmahSettings();
  // Build first so a missing zone is reported even before the API is connected.
  const input = buildShipmentInput(order, settings);
  if (!config.qemmah.ready || !config.qemmah.token) throw new QemmahNotConfigured();

  // TODO(qemmah) 1: confirm the mutation name and input type from El Qemmah's docs.
  const mutation = /* GraphQL */ `
    mutation SaveShipment($input: ShipmentInput!) {
      saveShipment(input: $input) { id code }
    }
  `;
  const res = await fetch(config.qemmah.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // TODO(qemmah) 2: confirm the auth header (Bearer token vs. a custom header).
      Authorization: `Bearer ${config.qemmah.token}`,
    },
    body: JSON.stringify({ query: mutation, variables: { input } }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { data?: { saveShipment?: { id?: string; code?: string } }; errors?: { message: string }[] };
  if (!res.ok || json.errors?.length) {
    throw new Error(`El Qemmah: ${json.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`}`);
  }
  // TODO(qemmah) 3: confirm which field is the tracking / shipment code.
  const tracking = json.data?.saveShipment?.code ?? json.data?.saveShipment?.id;
  if (!tracking) throw new Error("El Qemmah answered without a shipment code.");
  return { tracking: String(tracking), raw: json.data };
}
