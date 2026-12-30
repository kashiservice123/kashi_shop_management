import type { NextConfig } from "next";

const api = process.env.BACKEND_URL ?? "http://localhost:4600";

const nextConfig: NextConfig = {
  // same-origin API calls, so the login cookie works without CORS
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }];
  },
  outputFileTracingRoot: __dirname,
};

export default nextConfig;
