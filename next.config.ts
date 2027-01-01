import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright-core", "@sparticuz/chromium"],
  outputFileTracingExcludes: {
    // Keep individual filenames like "5" out of trace globs. Turbopack can
    // match them inside generated chunk hashes. check-build verifies exact paths.
    "/*": ["./data/**/*", "./.env*"],
    "next-server": ["./data/**/*", "./.env*"],
  },
  outputFileTracingIncludes: {
    // Playwright resolves this registry dynamically, outside Next's static trace.
    "/*": ["./node_modules/playwright-core/browsers.json"],
    "/jobs": ["./node_modules/@sparticuz/chromium/bin/**"],
    "/api/cv/*/pdf": ["./node_modules/@sparticuz/chromium/bin/**"],
    "/cv-builder/*": ["./node_modules/@sparticuz/chromium/bin/**"],
  },
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  // Serve account pages in one request. A cached partial shell can strand visitors
  // on a loading placeholder if the streamed continuation fails.
  cacheComponents: false,
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
