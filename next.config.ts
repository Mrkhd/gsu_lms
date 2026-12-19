import type { NextConfig } from "next";

/** Applied to every response. */
const securityHeaders = [
  // Only our own pages may frame us (lesson PDFs are framed same-origin): blocks clickjacking.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // Browsers ignore this over plain http, so it is harmless in development.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
]

/**
 * Page CSP. Deliberately without script-src: Next's inline bootstrap scripts would need
 * nonces. These directives still block framing by other sites, plugin content, <base>
 * hijacking and forms posting to other origins. File routes send their own stricter CSP.
 */
const pageCsp = [
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ")

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Everything except the file routes, which set a sandboxing CSP themselves.
        source: "/((?!media/|submissions/|library/covers/).*)",
        headers: [{ key: "Content-Security-Policy", value: pageCsp }],
      },
    ]
  },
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
