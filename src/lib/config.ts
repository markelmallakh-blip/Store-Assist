import { createHash } from "node:crypto";

// Central place for every environment variable the app reads.
// See .env.example for descriptions.

function bool(value: string | undefined, fallback = false) {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number) {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  shopify: {
    // e.g. your-store.myshopify.com
    domain: (process.env.SHOPIFY_STORE_DOMAIN ?? "").replace(/^https?:\/\//, "").replace(/\/$/, ""),
    apiVersion: process.env.SHOPIFY_API_VERSION || "2026-07",
    // Either a legacy admin-created custom app token...
    adminToken: process.env.SHOPIFY_ADMIN_TOKEN || "",
    // ...or a Dev Dashboard app (client credentials grant).
    clientId: process.env.SHOPIFY_CLIENT_ID || "",
    clientSecret: process.env.SHOPIFY_CLIENT_SECRET || "",
    // Webhook HMAC secret. Dev Dashboard apps sign webhooks with the client secret.
    webhookSecret: process.env.SHOPIFY_WEBHOOK_SECRET || process.env.SHOPIFY_CLIENT_SECRET || "",
    locationId: process.env.SHOPIFY_LOCATION_ID || "",
  },

  confirmation: {
    namespace: process.env.CONFIRMED_METAFIELD_NAMESPACE || "custom",
    key: process.env.CONFIRMED_METAFIELD_KEY || "confirmed",
    // Tag that means "confirmation message was sent" (set by CK automation later, or by the dashboard button).
    sentTag: process.env.CONFIRMATION_SENT_TAG || "confirmation-sent",
  },

  // WhatsApp order confirmation (Meta WhatsApp Cloud API). See .env.example.
  whatsapp: {
    // 360dialog (a WhatsApp partner; needed for coexistence with the WhatsApp Business app). When its API key
    // is set, messages go through 360dialog instead of Meta directly.
    d360Key: process.env.D360_API_KEY || "",
    d360Url: (process.env.D360_API_URL || "https://waba-v2.360dialog.io").replace(/\/$/, ""),
    // 360dialog doesn't sign webhooks: it sends this token in a header we set when connecting the webhook.
    webhookToken: derive("wa-hook", process.env.D360_API_KEY).slice(0, 40),
    token: process.env.WHATSAPP_TOKEN || "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
    // Meta app secret: checks the X-Hub-Signature-256 of incoming webhooks.
    appSecret: process.env.WHATSAPP_APP_SECRET || "",
    // Any string; pasted into Meta when registering the webhook. Derived from the app secret when empty.
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || derive("wa-verify", process.env.WHATSAPP_APP_SECRET).slice(0, 32),
    graphVersion: process.env.WHATSAPP_GRAPH_VERSION || "v25.0",
    templateName: process.env.WHATSAPP_TEMPLATE_NAME || "cupcairo_order_confirmation",
    templateLang: process.env.WHATSAPP_TEMPLATE_LANG || "ar",
    // true = every new Shopify order gets the template automatically. Off = only from the Orders page.
    autoSend: bool(process.env.CONFIRM_AUTO_SEND, false),
    // The store's WhatsApp Business number (shown on Orders → Setup).
    businessNumber: process.env.WHATSAPP_BUSINESS_NUMBER || "",
    // Test mode: when set, every WhatsApp message goes to this number instead of the customer.
    testPhone: process.env.CONFIRM_TEST_PHONE || "",
    // true = nothing is sent to customers and Shopify is not changed; actions are only recorded.
    dryRun: bool(process.env.CONFIRM_DRY_RUN, true),
  },

  confirmFlow: {
    // New orders older than this are never messaged automatically.
    lookbackHours: int(process.env.CONFIRM_LOOKBACK_HOURS, 72),
    reminderAfterHours: int(process.env.CONFIRM_REMINDER_HOURS, 6),
    giveUpAfterHours: int(process.env.CONFIRM_GIVE_UP_HOURS, 24),
    trackingMetafield: { namespace: "custom", key: process.env.QEMMAH_TRACKING_METAFIELD_KEY || "qemmah_tracking" },
    tags: {
      sent: process.env.CONFIRM_TAG_SENT || "wa-confirm-sent",
      confirmed: "confirmed",
      shipped: "shipped-qemmah",
      shipPending: "ship-pending",
      needsReview: "needs-review",
      wantsCancel: "customer-wants-cancel",
      noReply: "no-reply",
      noPhone: "no-phone",
    },
    // Fixed texts: the only free-form messages ever sent to customers (within 24h of their reply).
    afterConfirmMessage:
      process.env.CONFIRM_MSG_CONFIRMED || "شكراً لتأكيد طلبك ☕ هنبدأ نجهزه ونبعتلك رقم الشحنة أول ما يخرج 🙏",
    afterCancelMessage:
      process.env.CONFIRM_MSG_CANCEL || "وصلنا طلبك، حد من فريق CupCairo هيتواصل معاك قريب 🙏",
  },

  // El Qemmah Express (Accurate logistics GraphQL). The adapter stays off until QEMMAH_ADAPTER_READY=1.
  qemmah: {
    endpoint: process.env.QEMMAH_API_URL || "https://qimmah.lg.accuratess.com:8443/graphql",
    token: process.env.QEMMAH_API_TOKEN || "",
    ready: bool(process.env.QEMMAH_ADAPTER_READY, false),
    // Create the shipment right after a customer confirms. Off: the admin checks each shipment first.
    autoShip: bool(process.env.QEMMAH_AUTO_SHIP, false),
    trackingUrl: process.env.QEMMAH_TRACKING_URL || "",
    // Where "Add to shipment" opens El Qemmah to enter the shipment by hand.
    dashboardUrl: process.env.QEMMAH_DASHBOARD_URL || "https://qimmah.lg.accuratess.com/admin",
  },

  // How far back to look for open orders.
  lookbackDays: int(process.env.ORDER_LOOKBACK_DAYS, 60),

  // When true, selling a bundle also subtracts its single items from Shopify inventory.
  syncBundlesToShopify: bool(process.env.SYNC_BUNDLES_TO_SHOPIFY, false),

  // Orders created before this date are ignored by the sheet sync unless they are still unfulfilled
  // (the "Sync open orders" backfill picks those up).
  sheetSyncFrom: process.env.SHEET_SYNC_FROM || "",

  sheet: {
    id: process.env.GOOGLE_SHEET_ID || "",
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "",
    inventoryTab: process.env.SHEET_INVENTORY_TAB || "Inventory",
    logTab: process.env.SHEET_LOG_TAB || "Movements",
    columns: {
      variantId: process.env.SHEET_COL_VARIANT_ID || "Variant ID",
      sku: process.env.SHEET_COL_SKU || "SKU",
      name: process.env.SHEET_COL_NAME || "Product",
      qty: process.env.SHEET_COL_QTY || "Actual Qty",
      cost: process.env.SHEET_COL_COST || "Cost",
      updatedAt: process.env.SHEET_COL_UPDATED_AT || "Updated At",
    },
  },

  auth: {
    password: process.env.ADMIN_PASSWORD || "",
    // Optional: derived from the admin password when not set (changing the password then signs everyone out).
    sessionSecret: process.env.SESSION_SECRET || derive("session", process.env.ADMIN_PASSWORD),
    sessionDays: int(process.env.SESSION_DAYS, 30),
  },

  openai: {
    model: process.env.OPENAI_MODEL || "gpt-5.6",
  },

  claude: {
    model: process.env.CLAUDE_MODEL || "claude-opus-5",
    effort: (process.env.CLAUDE_EFFORT || "medium") as "low" | "medium" | "high" | "xhigh" | "max",
  },

  // APP_URL, or the address the host provides (Netlify: URL, Vercel: VERCEL_PROJECT_PRODUCTION_URL).
  appUrl: (
    process.env.APP_URL ||
    process.env.URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")
  ).replace(/\/$/, ""),
  // Optional: derived from the Shopify client secret when not set (netlify/functions/daily-sync.mts does the same).
  cronSecret: process.env.CRON_SECRET || derive("cron", process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_ADMIN_TOKEN),
};

/** A stable secret derived from another server-only secret, so fewer values need to be configured. */
function derive(purpose: string, from: string | undefined) {
  return from ? createHash("sha256").update(`store-assist:${purpose}:${from}`).digest("hex") : "";
}

export const sheetEnabled = () => Boolean(config.sheet.id && config.sheet.serviceAccountJson);
export const shopifyConfigured = () =>
  Boolean(config.shopify.domain && (config.shopify.adminToken || (config.shopify.clientId && config.shopify.clientSecret)));
export const whatsappProvider = (): "360dialog" | "meta" => (config.whatsapp.d360Key ? "360dialog" : "meta");
export const whatsappConfigured = () => Boolean(config.whatsapp.d360Key || (config.whatsapp.token && config.whatsapp.phoneNumberId));
export const qemmahConfigured = () => Boolean(config.qemmah.ready && config.qemmah.token);
export const claudeConfigured =() => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
export const openaiConfigured = () => Boolean(process.env.OPENAI_API_KEY);

/** Which AI reads receipt photos: RECEIPT_AI=claude|openai, else whichever key is set (Claude if both). */
export function receiptProvider(): "claude" | "openai" {
  const p = (process.env.RECEIPT_AI || "").toLowerCase();
  if (p === "openai" || p === "claude") return p;
  return openaiConfigured() && !claudeConfigured() ? "openai" : "claude";
}
export const receiptReady = () => (receiptProvider() === "openai" ? openaiConfigured() : claudeConfigured());
export const receiptModel = () => (receiptProvider() === "openai" ? config.openai.model : config.claude.model);
