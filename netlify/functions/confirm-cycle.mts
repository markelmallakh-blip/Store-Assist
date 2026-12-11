import { createHash } from "node:crypto";

/**
 * Netlify scheduled function, every 10 minutes: WhatsApp order confirmations
 * (message new orders when CONFIRM_AUTO_SEND=true, one reminder, then "no reply"). See /api/cron/confirmations.
 */
export default async () => {
  const base = (process.env.APP_URL || process.env.URL || "").replace(/\/$/, "");
  const from = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_ADMIN_TOKEN;
  const token = process.env.CRON_SECRET || (from ? createHash("sha256").update(`store-assist:cron:${from}`).digest("hex") : "");
  if (!base || !token || !process.env.WHATSAPP_TOKEN) return;
  const res = await fetch(`${base}/api/cron/confirmations`, { headers: { authorization: `Bearer ${token}` } });
  console.log("confirm-cycle", res.status, (await res.text()).slice(0, 500));
};

export const config = { schedule: "*/10 * * * *" };
