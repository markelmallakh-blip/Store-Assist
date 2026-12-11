import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Turbopack's build cache stores the env values it read (WhatsApp token, app secret...).
    // Netlify's secrets scan rejects that, so builds don't write it.
    turbopackFileSystemCacheForBuild: false,
  },
};

export default nextConfig;
