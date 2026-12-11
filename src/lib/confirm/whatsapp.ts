import { createHmac, timingSafeEqual } from "node:crypto";
import { config, whatsappProvider } from "@/lib/config";

/** Meta WhatsApp Cloud API: template + text sends, webhook signature check, Egyptian phone numbers. */

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** "01xxxxxxxxx", "+20 1xx…", "0020…", Arabic-Indic digits → "201xxxxxxxxx" (WhatsApp wa_id). */
export function toWaId(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = [...phone]
    .map((c) => {
      const i = ARABIC_DIGITS.indexOf(c);
      if (i >= 0) return String(i);
      const j = PERSIAN_DIGITS.indexOf(c);
      return j >= 0 ? String(j) : c;
    })
    .join("")
    .replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0") && d.length === 11) d = `2${d}`;
  if (d.startsWith("1") && d.length === 10) d = `20${d}`;
  // Egyptian mobiles: 20 + 1[0125] + 8 digits. Other countries: accept 10–15 digits as given.
  if (d.startsWith("20")) return /^201[0125]\d{8}$/.test(d) ? d : null;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** Template body parameters may not contain newlines, tabs or 4+ spaces in a row. */
export function sanitizeParam(value: string, max = 500) {
  const v = value.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim();
  return (v || "-").slice(0, max);
}

export class WhatsAppError extends Error {}

async function graphCall<T>(path: string, init?: { method: "POST"; body: Record<string, unknown> }): Promise<T> {
  const { token, phoneNumberId, graphVersion } = config.whatsapp;
  if (!token || !phoneNumberId) throw new WhatsAppError("WhatsApp isn't connected (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID).");
  const res = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number; error_user_msg?: string } };
  if (!res.ok || json.error) {
    throw new WhatsAppError(`WhatsApp (${res.status}${json.error?.code ? ` / ${json.error.code}` : ""}): ${json.error?.error_user_msg ?? json.error?.message ?? "error"}`);
  }
  return json;
}

export type NumberStatus = { number: string | null; name: string | null; status: string | null; quality: string | null; platform: string | null };

/** The sending number as Meta sees it: CONNECTED means it can send; PENDING means it still needs Register. */
export async function numberStatus(): Promise<NumberStatus> {
  const n = await graphCall<{ display_phone_number?: string; verified_name?: string; status?: string; quality_rating?: string; platform_type?: string }>(
    "?fields=display_phone_number,verified_name,status,quality_rating,platform_type",
  );
  return { number: n.display_phone_number ?? null, name: n.verified_name ?? null, status: n.status ?? null, quality: n.quality_rating ?? null, platform: n.platform_type ?? null };
}

/** Register the number for the Cloud API. `pin` becomes (or must match) its 6-digit two-step verification PIN. */
export async function registerNumber(pin: string) {
  if (!/^\d{6}$/.test(pin)) throw new WhatsAppError("The PIN must be 6 digits");
  await graphCall("/register", { method: "POST", body: { messaging_product: "whatsapp", pin } });
  return numberStatus();
}

/** Send one message through Meta's Cloud API or 360dialog (same message format, different address and key). */
async function graph(body: Record<string, unknown>): Promise<string> {
  const { token, phoneNumberId, graphVersion, d360Key, d360Url } = config.whatsapp;
  const via360 = whatsappProvider() === "360dialog";
  if (!via360 && (!token || !phoneNumberId)) throw new WhatsAppError("WhatsApp isn't connected (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID).");
  const res = await fetch(via360 ? `${d360Url}/messages` : `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: via360
      ? { "Content-Type": "application/json", "D360-API-KEY": d360Key }
      : { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    error?: { message?: string; code?: number; error_data?: { details?: string } };
    meta?: { developer_message?: string };
  };
  if (json.error?.code === 133010) {
    throw new WhatsAppError("The sending number isn't registered with WhatsApp yet. Open Setup on the Orders page and press Register number.");
  }
  if (!res.ok || !json.messages?.[0]?.id) {
    const why = json.error?.error_data?.details ?? json.error?.message ?? json.meta?.developer_message ?? "no message id";
    throw new WhatsAppError(`WhatsApp send failed (${res.status}${json.error?.code ? ` / ${json.error.code}` : ""}): ${why}`);
  }
  return json.messages[0].id;
}

// ---------- 360dialog setup ----------

async function d360<T>(path: string, init?: { method: "POST"; body: unknown }): Promise<T> {
  const { d360Key, d360Url } = config.whatsapp;
  if (!d360Key) throw new WhatsAppError("Set D360_API_KEY on Netlify first");
  const res = await fetch(`${d360Url}${path}`, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json", "D360-API-KEY": d360Key },
    body: init ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; error_user_msg?: string }; meta?: { developer_message?: string } };
  if (!res.ok) {
    const why = json.error?.error_user_msg ?? json.error?.message ?? json.meta?.developer_message ?? res.statusText;
    throw new WhatsAppError(`360dialog (${res.status}): ${why}`);
  }
  return json;
}

/** Point the number's webhook at the dashboard, with the token header our webhook route checks. */
export async function connect360Webhook(url: string) {
  await d360("/v1/configs/webhook", { method: "POST", body: { url, headers: { "X-Webhook-Token": config.whatsapp.webhookToken } } });
  return { ok: true, url };
}

export type TemplateInfo = { name: string; language: string; status: string; reason: string | null };

/** The account's templates with this name (any language), as 360dialog reports them. */
export async function list360Templates(name: string): Promise<TemplateInfo[]> {
  const json = await d360<Record<string, unknown>>(`/message_templates?limit=200`);
  const rows = (Object.values(json).find(Array.isArray) ?? []) as { name?: string; language?: string; status?: string; rejected_reason?: string }[];
  return rows
    .filter((t) => t.name === name)
    .map((t) => ({ name: t.name ?? name, language: t.language ?? "", status: t.status ?? "unknown", reason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null }));
}

/** Submit a template for Meta's review through 360dialog (same definition format as Meta's). */
export async function submit360Template(template: Record<string, unknown>) {
  return d360<{ id?: string; status?: string }>("/message_templates", { method: "POST", body: template });
}

/** 360dialog webhooks carry the token we gave it; Meta's carry an app-secret signature. */
export function verifyWebhookToken(header: string | null): boolean {
  const token = config.whatsapp.webhookToken;
  if (!token || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sendConfirmationTemplate(to: string, params: string[], orderId: string) {
  return graph({
    to,
    type: "template",
    template: {
      name: config.whatsapp.templateName,
      language: { code: config.whatsapp.templateLang },
      components: [
        { type: "body", parameters: params.map((p) => ({ type: "text", text: sanitizeParam(p) })) },
        { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: `CONFIRM|${orderId}` }] },
        { type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: `CANCEL|${orderId}` }] },
      ],
    },
  });
}

/** Free-form text: only allowed within 24h of the customer's last message. */
export function sendText(to: string, text: string) {
  return graph({ to, type: "text", text: { preview_url: false, body: text } });
}

export function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = config.whatsapp.appSecret;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** One customer message from a webhook, flattened. */
export type InboundMessage = {
  id: string;
  from: string;
  at: string;
  kind: "text" | "button" | "reaction" | "other";
  text: string;
  /** Quick-reply payload, e.g. "CONFIRM|gid://shopify/Order/1". */
  payload: string | null;
  /** The id of our message they replied to / reacted to. */
  contextId: string | null;
};

export type StatusUpdate = { messageId: string; status: string; at: string; error: string | null };

type WebhookBody = {
  entry?: {
    changes?: {
      value?: {
        messages?: {
          id: string;
          from: string;
          timestamp: string;
          type: string;
          text?: { body: string };
          button?: { text: string; payload: string };
          interactive?: { button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
          reaction?: { message_id: string; emoji: string };
          context?: { id: string };
        }[];
        statuses?: { id: string; status: string; timestamp: string; errors?: { title?: string; message?: string }[] }[];
      };
    }[];
  }[];
};

type ChangeValue = NonNullable<NonNullable<NonNullable<WebhookBody["entry"]>[number]["changes"]>[number]["value"]>;

export function parseWebhook(raw: WebhookBody & ChangeValue): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  // Meta (and 360dialog's Cloud API) nest messages in entry[].changes[].value; older 360dialog payloads are flat.
  const body: WebhookBody = raw.entry ? raw : { entry: [{ changes: [{ value: { messages: raw.messages, statuses: raw.statuses } }] }] };
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      for (const m of v.messages ?? []) {
        const at = new Date(Number(m.timestamp) * 1000 || Date.now()).toISOString();
        const base = { id: m.id, from: m.from, at, contextId: m.context?.id ?? null };
        if (m.type === "text") messages.push({ ...base, kind: "text", text: m.text?.body ?? "", payload: null });
        else if (m.type === "button") messages.push({ ...base, kind: "button", text: m.button?.text ?? "", payload: m.button?.payload ?? null });
        else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          messages.push({ ...base, kind: "button", text: r?.title ?? "", payload: r?.id ?? null });
        } else if (m.type === "reaction")
          messages.push({ ...base, kind: "reaction", text: m.reaction?.emoji ?? "", payload: null, contextId: m.reaction?.message_id ?? base.contextId });
        else messages.push({ ...base, kind: "other", text: `[${m.type}]`, payload: null });
      }
      for (const s of v.statuses ?? []) {
        const err = s.errors?.[0];
        statuses.push({
          messageId: s.id,
          status: s.status,
          at: new Date(Number(s.timestamp) * 1000 || Date.now()).toISOString(),
          error: err ? (err.message ?? err.title ?? "failed") : null,
        });
      }
    }
  }
  return { messages, statuses };
}
