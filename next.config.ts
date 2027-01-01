import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright-core", "@sparticuz/chromium"],
  outputFileTracingExcludes: {
    "/*": ["./data/**/*", "./.env*", "./5"],
    "next-server": ["./data/**/*", "./.env*", "./5"],
  },
  outputFileTracingIncludes: {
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
