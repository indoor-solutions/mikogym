import path from "node:path";
import type { NextConfig } from "next";

// Upstream CSP and security headers, verbatim (vendor/opengym web/Dockerfile:121, web/nginx.conf.template:35-38).
const CSP =
  "default-src 'self'; script-src 'self' 'sha256-G6hveK3W3qL6wotsg9mMbpCvPnzXurSHhi8Jb3TS2Vc='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data:; connect-src 'self' https: http:; worker-src 'self'; manifest-src 'self'; frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Content-Security-Policy", value: CSP },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@mikogym/domain"],
  turbopack: {
    // Monorepo root, so workspace packages resolve.
    root: path.join(__dirname, "../.."),
  },
  async rewrites() {
    // `/` is the static SPA shell: no function invocation per boot.
    return {
      beforeFiles: [{ source: "/", destination: "/index.html" }],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        source: "/assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      ...["/index.html", "/sw.js", "/manifest.json"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
      })),
    ];
  },
};

export default nextConfig;
