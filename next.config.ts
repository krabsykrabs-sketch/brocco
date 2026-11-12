import type { NextConfig } from "next";

/**
 * Baseline security headers on every response.
 *
 * Deliberately NO script-src / default-src Content-Security-Policy: Next's
 * inline bootstrap scripts need nonces or hashes, and a policy that has not
 * been tested against every page would break the app for real users. The
 * one CSP directive set here, frame-ancestors, only governs who may embed us.
 */
const securityHeaders = [
  // Browsers ignore this over plain http, so local development is unaffected.
  // No includeSubDomains/preload: other hosts under the domain are not ours
  // to commit to https from here.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nobody frames the app: clickjacking protection, old and new spelling.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // Microphone stays available to our own pages (voice dictation in chat);
  // features the app never uses are switched off. Anything not listed
  // (screen wake lock for the workout player, …) keeps its browser default.
  {
    key: "Permissions-Policy",
    value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
