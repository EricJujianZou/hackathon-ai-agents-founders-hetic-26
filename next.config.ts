import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 is a native module; keep it out of the server bundle.
  serverExternalPackages: ["better-sqlite3"],
  // The demo video slides are one static file at public/slides/index.html; serve it at /slides too.
  async rewrites() {
    return [{ source: "/slides", destination: "/slides/index.html" }];
  },
};

export default nextConfig;
