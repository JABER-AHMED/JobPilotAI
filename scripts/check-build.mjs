import { globSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

// Inspect paths only. Local CVs and credentials must never become deployment assets.
const required = new Set(["api/cv/[id]/pdf/route", "(app)/cv-builder/[id]/page"]);
for (const trace of globSync(".next/**/*.nft.json")) {
  const files = JSON.parse(readFileSync(trace,"utf8")).files.map(file =>
    relative(process.cwd(),resolve(dirname(trace),file)).replaceAll("\\","/"));
  if (files.some(file => /^(?:data\/|\.env|5$)|\.(?:dump|backup|pem|pdf)$/i.test(file))) {
    throw new Error("Private files referenced by build trace " + trace);
  }
  const route = trace.replaceAll("\\","/").replace(/^\.next\/server\/app\//,"").replace(/\.js\.nft\.json$/,"");
  if (required.has(route) && ["chromium.br","fonts.tar.br","swiftshader.tar.br","al2023.tar.br"]
    .every(name => files.includes("node_modules/@sparticuz/chromium/bin/"+name))) required.delete(route);
}
if (required.size) throw new Error("Browser assets missing for " + [...required].join(", "));
console.log("Verified private file exclusions and packaged PDF browser assets.");
