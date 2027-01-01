import type { NextConfig } from "next";
import path from "path";

const monorepoRoot = path.join(__dirname, "..", "..");

const nextConfig: NextConfig = {
  /** Upload BCG TV (multipart via /api/media): middleware buffer ≥ 35 MB (vídeos até 30 MiB). */
  experimental: {
    proxyClientMaxBodySize: "35mb",
  },
  /** Build de produção usa webpack (`next build --webpack`) — Turbopack falha com `next/font` multi-weight (ex.: Playfair). */
  reactCompiler: true,
  outputFileTracingRoot: monorepoRoot,
  turbopack: {
    root: monorepoRoot,
  },
  /** Evita redirect /dashboard ↔ /dashboard/ que causa ERR_TOO_MANY_REDIRECTS com Nginx/CloudFront */
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      { source: "/dashboard/tipos", destination: "/dashboard/cadastros/tipos", permanent: true },
      { source: "/dashboard/tipos/:path*", destination: "/dashboard/cadastros/tipos/:path*", permanent: true },
      { source: "/favicon.ico", destination: "/bcg-logo.png", permanent: false },
    ];
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com", pathname: "/**" },
      { protocol: "https", hostname: "www.bostoncitygroup.biz", pathname: "/**" },
      { protocol: "https", hostname: "bcg-platform-assets.s3.us-east-1.amazonaws.com", pathname: "/**" },
      { protocol: "https", hostname: "bcg-platform-assets.s3.amazonaws.com", pathname: "/**" },
    ],
  },
};

export default nextConfig;
