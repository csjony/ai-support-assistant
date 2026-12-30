// Builds the demo: the app's own page and chat route, bundled for the browser, with the SDK
// client replaced by one that replays recorded answers. Nothing here needs an API key.
//   npx tsx demo/build.ts <out dir>
import { build, type BuildOptions } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const out = process.argv[2] ?? "site";
const root = resolve(__dirname, "..");
const app = (f: string) => join(__dirname, "app", f);
mkdirSync(out, { recursive: true });

const common: BuildOptions = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  loader: { ".woff2": "file" },
  define: { "process.env.NODE_ENV": '"production"' },
};

async function main() {
  await build({
    ...common,
    entryPoints: [app("main.tsx")],
    outfile: join(out, "chat.js"),
    alias: {
      "@anthropic-ai/sdk": app("anthropic.ts"),
      "@/lib/logger": app("logger.ts"),
      "@/lib": join(root, "lib"),
      "node:crypto": app("crypto.ts"),
    },
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } },
  });
  await build({ ...common, entryPoints: [app("app.css")], outfile: join(out, "app.css") });
  await build({ ...common, minify: false, entryPoints: [join(__dirname, "play.ts")], outfile: join(out, "guardrails.js") });
  for (const f of ["guardrails.html", "app.js", "demo.css"]) copyFileSync(join(__dirname, f), join(out, f));
  copyFileSync(app("index.html"), join(out, "index.html"));
  console.log(`wrote ${out}`);
}

void main();
