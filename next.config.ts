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
  cacheComponents: true,
  partialPrefetching: true,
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
