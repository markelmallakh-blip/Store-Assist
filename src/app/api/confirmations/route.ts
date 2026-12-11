import { handle } from "@/lib/api";
import {
  clearReview,
  d360Setup,
  confirmOrder,
  draftShipment,
  loadBoard,
  markCancelRequest,
  previewMessage,
  runCycle,
  saveTracking,
  sendForOrder,
  shipOrder,
  unconfirmOrder,
} from "@/lib/confirm/flow";
import { getQemmahSettings, saveQemmahSettings, type QemmahSettings } from "@/lib/confirm/qemmah";
import { dismissUnmatched } from "@/lib/confirm/store";
import { numberStatus, registerNumber } from "@/lib/confirm/whatsapp";
import type { ShipmentDraft } from "@/lib/confirm/shipment-draft";

export const maxDuration = 120;

export const GET = handle(async (request: Request) => {
  const params = new URL(request.url).searchParams;
  const draftFor = params.get("draft");
  if (draftFor) return draftShipment(draftFor);
  const messageFor = params.get("message");
  if (messageFor) return previewMessage(messageFor);
  const days = Math.min(60, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 14));
  return loadBoard(days);
});

type Body = { action: string; orderId?: string; tracking?: string; id?: string; settings?: QemmahSettings; draft?: Partial<ShipmentDraft>; pin?: string };

export const POST = handle(async (request: Request) => {
  const body = (await request.json()) as Body;
  const orderId = body.orderId ?? "";
  const needOrder = () => {
    if (!orderId.startsWith("gid://shopify/Order/")) throw new Error("Missing orderId");
  };
  switch (body.action) {
    case "send":
      needOrder();
      return sendForOrder(orderId, { by: "admin" });
    case "confirm":
      needOrder();
      return confirmOrder(orderId, "admin");
    case "d360-webhook":
      return d360Setup("webhook");
    case "d360-template":
      return d360Setup("template");
    case "d360-status":
      return d360Setup("status");
    case "number-status":
      return numberStatus();
    case "register-number":
      return registerNumber(String(body.pin ?? "").trim());
    case "unconfirm":
      needOrder();
      return unconfirmOrder(orderId);
    case "draft-shipment":
      needOrder();
      return draftShipment(orderId);
    case "ship":
      needOrder();
      if (!body.draft) throw new Error("Check the shipment details first");
      return shipOrder(orderId, "admin", undefined, body.draft);
    case "tracking":
      needOrder();
      await saveTracking(orderId, body.tracking ?? "", "admin");
      return { ok: true };
    case "cancel-request":
      needOrder();
      await markCancelRequest(orderId);
      return { ok: true };
    case "clear-review":
      needOrder();
      await clearReview(orderId);
      return { ok: true };
    case "dismiss-unmatched":
      await dismissUnmatched(body.id ?? "");
      return { ok: true };
    case "run-cycle":
      return runCycle();
    case "get-shipping":
      return getQemmahSettings();
    case "save-shipping":
      if (!body.settings) throw new Error("Missing settings");
      await saveQemmahSettings(body.settings);
      return { ok: true };
    default:
      throw new Error(`Unknown action ${body.action}`);
  }
});
