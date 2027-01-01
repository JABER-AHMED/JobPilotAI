import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

// Check each server entry against its own deployment trace. A local Next server
// can load untraced chunks from disk, masking failures in a packaged function.
function checkChunks(trace, files) {
  const entry = trace.slice(0, -".nft.json".length);
  const packaged = new Set(files);
  const source = readFileSync(entry, "utf8");
  for (const [, chunk] of source.matchAll(/["'](server\/chunks\/[^"']+\.js)["']/g)) {
    const file = ".next/" + chunk;
    if (!packaged.has(file) || !existsSync(file)) {
      throw new Error(`Missing server chunk ${chunk} in ${trace}. Check outputFileTracingExcludes.`);
    }
  }
}

// Local CVs and credentials must never become deployment assets.
const required = new Set(["(app)/jobs/page","api/cv/[id]/pdf/route", "(app)/cv-builder/[id]/page"]);
for (const trace of globSync(".next/**/*.nft.json")) {
  const files = JSON.parse(readFileSync(trace,"utf8")).files.map(file =>
    relative(process.cwd(),resolve(dirname(trace),file)).replaceAll("\\","/"));
  if (files.some(file => /^(?:data\/|\.env|5$)|\.(?:dump|backup|pem|pdf)$/i.test(file))) {
    throw new Error("Private files referenced by build trace " + trace);
  }
  const normalized = trace.replaceAll("\\","/");
  if (normalized.startsWith(".next/server/") && normalized.endsWith(".js.nft.json")) checkChunks(trace, files);
  // Playwright reads its browser registry at runtime through a computed path.
  const registry = "node_modules/playwright-core/browsers.json";
  if (normalized.startsWith(".next/server/app/") &&
      files.some(file => /^node_modules\/playwright-core\/index\.m?js$/.test(file)) &&
      (!files.includes(registry) || !existsSync(registry))) {
    throw new Error(`Missing ${registry} in ${trace}. Check outputFileTracingIncludes.`);
  }
  const route = normalized.replace(/^\.next\/server\/app\//,"").replace(/\.js\.nft\.json$/,"");
  if (required.has(route) && ["chromium.br","fonts.tar.br","swiftshader.tar.br","al2023.tar.br"]
    .every(name => files.includes("node_modules/@sparticuz/chromium/bin/"+name))) required.delete(route);
}
if (required.size) throw new Error("Browser assets missing for " + [...required].join(", "));
console.log("Verified server chunks, private file exclusions and packaged PDF browser assets.");
