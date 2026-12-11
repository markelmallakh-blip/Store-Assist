import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

// Everything is behind the admin password except the login and privacy pages, Shopify webhooks, the cron hook
// and generated marketing images under /media (Shopify and Meta download those)
// (those verify their own signatures).
export function proxy(request: NextRequest) {
  // Local `next dev` skips the password screen; production builds always require it.
  if (process.env.NODE_ENV === "development") return NextResponse.next();
  if (verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = request.nextUrl.pathname === "/" ? "" : `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!login|privacy|media/|api/auth|api/webhooks|api/cron|_next/static|_next/image|favicon.ico|icon.svg|apple-icon|manifest.webmanifest).*)",
  ],
};
