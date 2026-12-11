"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  IconBox,
  IconBulb,
  IconCamera,
  IconHome,
  IconLayers,
  IconMegaphone,
  IconMenu,
  IconSettings,
  IconTag,
  IconTruck,
  IconWallet,
  IconX,
} from "./icons";

// Add a page here and it appears in the menu (phone and tablet) and in the header (laptop).
const NAV: { href: string; label: string; Icon: (p: { className?: string }) => React.ReactNode }[] = [
  { href: "/", label: "Today", Icon: IconHome },
  { href: "/orders", label: "Orders", Icon: IconTruck },
  { href: "/accounting", label: "Accounting", Icon: IconWallet },
  { href: "/purchase", label: "Purchase", Icon: IconCamera },
  { href: "/products", label: "Products", Icon: IconBox },
  { href: "/market", label: "Market price", Icon: IconTag },
  { href: "/recommendations", label: "Recommendations", Icon: IconBulb },
  { href: "/marketing", label: "Marketing", Icon: IconMegaphone },
  { href: "/bundles", label: "Bundles", Icon: IconLayers },
  { href: "/settings", label: "Settings", Icon: IconSettings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);
  // Close the menu once a page is picked.
  if (open && openedAt !== pathname) {
    setOpen(false);
    setOpenedAt(pathname);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (pathname === "/login" || pathname === "/privacy") return <>{children}</>;
  const active = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
  const current = NAV.find((n) => active(n.href));

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/80 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          <Link href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-lg bg-surface-2 text-[13px] font-bold text-neon ring-1 ring-neon/60 glow-neon">SA</span>
            <span>Store Assist</span>
            <span className="hidden text-sm font-normal text-fg-muted sm:inline md:hidden 2xl:inline">· Cupcairo</span>
          </Link>
          <nav className="ml-auto hidden gap-1 md:flex">
            {NAV.map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                title={label}
                className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-sm transition ${
                  active(href) ? "bg-neon/10 font-medium text-neon" : "text-fg-muted hover:bg-surface-3"
                }`}
              >
                <Icon className="size-4" />
                <span className="hidden xl:inline">{label}</span>
              </Link>
            ))}
          </nav>
          <button
            type="button"
            onClick={() => {
              setOpen((o) => !o);
              setOpenedAt(pathname);
            }}
            aria-expanded={open}
            aria-controls="app-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            className="ml-auto flex h-10 items-center gap-2 rounded-xl px-3 text-sm ring-1 ring-inset ring-line-strong transition hover:bg-surface-2 active:scale-[0.98] md:hidden"
          >
            {current && !open && <span className="text-fg-muted">{current.label}</span>}
            {open ? <IconX className="size-5" /> : <IconMenu className="size-5" />}
          </button>
        </div>
      </header>

      {open && (
        <>
          <button type="button" aria-label="Close menu" className="fixed inset-0 z-20 bg-black/50 md:hidden" onClick={() => setOpen(false)} />
          <nav
            id="app-menu"
            className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-30 max-h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] overflow-y-auto border-b border-line bg-surface px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 shadow-2xl md:hidden"
          >
            {NAV.map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={active(href) ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] transition ${
                  active(href) ? "bg-neon/10 font-medium text-neon" : "text-fg hover:bg-surface-2"
                }`}
              >
                <Icon className="size-5 shrink-0" />
                {label}
              </Link>
            ))}
          </nav>
        </>
      )}

      <main className="pb-safe mx-auto max-w-6xl px-4 pt-4 md:pt-6">{children}</main>
    </div>
  );
}
