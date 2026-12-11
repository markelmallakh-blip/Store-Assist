import { handle } from "@/lib/api";
import {
  clearReview,
  confirmOrder,
  loadBoard,
  markCancelRequest,
  runCycle,
  saveTracking,
  sendForOrder,
  shipOrder,
} from "@/lib/confirm/flow";
import { getQemmahSettings, saveQemmahSettings, type QemmahSettings } from "@/lib/confirm/qemmah";
import { dismissUnmatched } from "@/lib/confirm/store";

export const maxDuration = 120;

export const GET = handle(async (request: Request) => {
  const days = Math.min(60, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 14));
  return loadBoard(days);
});

type Body = { action: string; orderId?: string; tracking?: string; id?: string; settings?: QemmahSettings };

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
    case "ship":
      needOrder();
      return shipOrder(orderId, "admin");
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
