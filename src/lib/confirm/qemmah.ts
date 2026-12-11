import { config } from "@/lib/config";
import { readJson, writeJson } from "@/lib/app-store";
import type { FlowOrder } from "@/lib/shopify/confirm-orders";
import type { ShipmentDraft } from "./shipment-draft";

/**
 * El Qemmah Express (القمة الإماراتية اكسبريس) on the Accurate logistics system.
 * CupCairo = customer code 993, branch Maadi, type MERCHANT.
 *
 * The admin approves every shipment on the Orders page first (see shipment-draft.ts). The HTTP call is
 * NOT finished: the exact SaveShipment mutation, auth header and response field need El Qemmah's API
 * docs and token. Until QEMMAH_ADAPTER_READY=1 an approved shipment is tagged ship-pending and the
 * admin enters it in El Qemmah and adds the tracking number by hand.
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

/**
 * The shipment exactly as the admin approved it: the four fixed choices, the package value and the
 * recipient's name, city, area and address. Nothing else is sent; sender data stays as El Qemmah has it.
 */
export function buildShipmentInput(draft: ShipmentDraft) {
  // TODO(qemmah) 4: El Qemmah may want codes/ids instead of these Arabic labels (type, payment, price
  // type, openable, city and area). Map them here once their API docs arrive.
  return {
    type: draft.orderType,
    paymentType: draft.paymentType,
    packageValue: draft.packageValue,
    priceType: draft.priceType,
    openable: draft.openable,
    recipientName: draft.recipientName,
    recipientMobile: draft.mobile,
    recipientCity: draft.city,
    recipientArea: draft.area,
    recipientAddress: draft.address,
  };
}

export type ShipmentResult = { tracking: string; raw?: unknown };

export async function createQemmahShipment(draft: ShipmentDraft): Promise<ShipmentResult> {
  const input = buildShipmentInput(draft);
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
