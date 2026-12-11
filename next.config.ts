import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Baked into this build (page and server alike) so an open dashboard can tell a newer deploy is live.
  env: { APP_BUILD: process.env.COMMIT_REF || process.env.DEPLOY_ID || String(Date.now()) },
  experimental: {
    // Turbopack's build cache stores the env values it read (WhatsApp token, app secret...).
    // Netlify's secrets scan rejects that, so builds don't write it.
    turbopackFileSystemCacheForBuild: false,
  },
};

export default nextConfig;
