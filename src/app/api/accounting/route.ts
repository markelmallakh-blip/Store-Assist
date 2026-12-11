import { handle } from "@/lib/api";
import { accountingReport, addExpense, addPayment, addTransfer, deleteEntry, saveSettings, setDeliverer } from "@/lib/accounting";

export const maxDuration = 60;

/** Profit for ?from=YYYY-MM-DD&to=YYYY-MM-DD, plus balances, entries and settings. */
export const GET = handle(async (request: Request) => {
  const p = new URL(request.url).searchParams;
  return accountingReport(p.get("from") ?? "", p.get("to") ?? "");
});

type Body =
  | { action: "settings"; settings: Parameters<typeof saveSettings>[0] }
  | { action: "expense"; entry: Parameters<typeof addExpense>[0] }
  | { action: "payment"; entry: Parameters<typeof addPayment>[0] }
  | { action: "transfer"; entry: Parameters<typeof addTransfer>[0] }
  | { action: "delete"; kind: "expense" | "payment" | "transfer"; id: string }
  | { action: "deliverer"; orderId: string; tag: string };

export const POST = handle(async (request: Request) => {
  const b = (await request.json()) as Body;
  switch (b.action) {
    case "settings":
      return saveSettings(b.settings);
    case "expense":
      return addExpense(b.entry);
    case "payment":
      return addPayment(b.entry);
    case "transfer":
      return addTransfer(b.entry);
    case "delete":
      return deleteEntry(b.kind, b.id);
    case "deliverer":
      return setDeliverer(b.orderId, b.tag);
    default:
      throw new Error("Unknown action");
  }
});
