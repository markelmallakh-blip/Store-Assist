"use client";

import { useEffect } from "react";

/**
 * Phones keep the dashboard open in the background for days. Each time it comes back to the front,
 * check whether a newer version was deployed and reload into it.
 */
export function UpdateWatcher() {
  useEffect(() => {
    const mine = process.env.APP_BUILD;
    let checking = false;
    async function check() {
      if (checking || document.visibilityState !== "visible" || !mine) return;
      checking = true;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        const { build } = res.ok ? ((await res.json()) as { build: string | null }) : { build: null };
        if (build && build !== mine) window.location.reload();
      } catch {
        // offline: try again next time
      } finally {
        checking = false;
      }
    }
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 5 * 60_000);
    check();
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.clearInterval(timer);
    };
  }, []);
  return null;
}
