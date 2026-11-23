import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Allow larger course-material / assignment uploads through Server Actions
    // (default is 1 MB). Keep nginx `client_max_body_size` >= this value.
    serverActions: {
      bodySizeLimit: "100mb",
    },
    // `src/proxy.ts` runs on every page request, and Next buffers the body for it
    // (default 10 MB). Anything larger is silently truncated before it reaches the
    // Server Action ("Unexpected end of form"), so keep this in step with the
    // Server Actions limit above.
    proxyClientMaxBodySize: "100mb",
  },
};

export default nextConfig;
