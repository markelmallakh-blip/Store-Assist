import type { Metadata } from "next";

// Public page (no login): Meta needs a privacy policy URL to publish the WhatsApp app.
export const metadata: Metadata = {
  title: "Privacy policy · CupCairo",
  description: "How CupCairo uses your details when confirming and shipping your order over WhatsApp.",
};

const UPDATED = "December 11, 2026";
const WHATSAPP = "+20 103 108 0459";

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-sm leading-relaxed text-fg-muted">
      <h1 className="text-2xl font-semibold text-fg">Privacy policy</h1>
      <p className="mt-1 text-xs">CupCairo · last updated {UPDATED}</p>

      <Section title="What this covers">
        CupCairo is a coffee shop in Cairo, Egypt. When you order from our online store, we confirm the order with you on
        WhatsApp and send it with our courier. This page explains what information we use for that, and why.
      </Section>

      <Section title="What we use">
        Your name, mobile number, delivery address, the items in your order and its total, and the replies you send us on
        WhatsApp (for example &ldquo;confirm&rdquo; or &ldquo;cancel&rdquo;).
      </Section>

      <Section title="Why we use it">
        Only to confirm your order, answer your request to change or cancel it, and deliver it. We send you WhatsApp
        messages about your order only. We don&apos;t send marketing messages through this service, and we don&apos;t sell
        or rent your information.
      </Section>

      <Section title="Who we share it with">
        <ul className="list-disc space-y-1 pl-5">
          <li>Meta (WhatsApp), which carries our messages to you.</li>
          <li>Shopify, where our store and your order are kept.</li>
          <li>El Qemmah Express, our courier: your name, mobile number and address, so they can deliver the order.</li>
          <li>Netlify, which hosts our order dashboard.</li>
        </ul>
      </Section>

      <Section title="How long we keep it">
        As long as we need it for your order, its delivery, returns and our accounting records, as required by Egyptian law.
      </Section>

      <Section title="Your choices">
        You can ask us to stop messaging you, or to see, correct or delete your information, by sending us a WhatsApp
        message at <bdi className="text-fg">{WHATSAPP}</bdi>.
      </Section>

      <div dir="rtl" className="mt-10 border-t border-line pt-6 text-start">
        <h2 className="text-lg font-semibold text-fg">سياسة الخصوصية</h2>
        <p className="mt-2">
          بنستخدم اسمك ورقم موبايلك وعنوانك وتفاصيل طلبك وردودك على واتساب علشان نأكد الطلب ونشحنه بس. مش بنبعت رسائل
          دعاية من خلال الخدمة دي، ومش بنبيع بياناتك. بنشارك البيانات اللازمة مع واتساب (Meta) وShopify وشركة القمة
          إكسبريس للشحن وNetlify. لو عايز توقف الرسائل أو تعدل أو تمسح بياناتك، ابعتلنا على واتساب{" "}
          <bdi className="text-fg">{WHATSAPP}</bdi>.
        </p>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}
