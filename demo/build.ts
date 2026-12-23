// Builds the demo page: bundles the app's guardrail code for the browser and copies the
// page. The page runs that code live; nothing here calls the Claude API, so it needs no key.
//   npx tsx demo/build.ts <out dir>
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "site";
mkdirSync(out, { recursive: true });
async function main() {
  await build({
  entryPoints: [join(__dirname, "play.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: join(out, "guardrails.js"),
  legalComments: "none",
  });
  for (const f of ["index.html", "app.js", "demo.css"]) copyFileSync(join(__dirname, f), join(out, f));
  console.log(`wrote ${out}`);
}

void main();
