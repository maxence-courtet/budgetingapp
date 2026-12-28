import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server in .next/standalone: smaller image and less memory than `next start`.
  output: "standalone",
  // Trace files from this folder (a lockfile higher up would otherwise nest the output).
  outputFileTracingRoot: process.cwd(),
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "",
  },
  // Local dev only (dev/start.mjs): the API on the page's own address, for browsers that block a second port.
  async rewrites() {
    const target = process.env.DEV_API_PROXY;
    return target ? [{ source: "/backend/:path*", destination: `${target}/:path*` }] : [];
  },
};

export default nextConfig;
