import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return {
      // /cdn/... files that are not in public/ (Shopify CDN size variants like _160x160, built on the fly by Shopify):
      // served by src/app/api/cdn from the local original
      afterFiles: [{ source: "/cdn/:path*", destination: "/api/cdn/:path*" }],
    };
  },
};

export default nextConfig;
