// Screenshots for the demo page. Needs two running copies of the app: one normal (no API
// key, so nothing is sent) and one started with DAILY_BUDGET_USD=0. With a fourth argument,
// also checks the built demo page and takes shots of its playground.
//   node .github/scripts/shots.mjs <app url> <app with spent budget url> <out dir> [demo url]
import { chromium } from "playwright";

const [app, spent, out, demo] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });

await page.goto(app);
await page.getByPlaceholder("Type your question").fill("How do I share a folder with someone outside my team?");
await page.screenshot({ path: `${out}/chat.png` });

await page.goto(spent);
await page.getByPlaceholder("Type your question").fill("Can I get a refund for last month?");
await page.keyboard.press("Enter");
await page.locator(".error").waitFor();
await page.screenshot({ path: `${out}/budget.png` });

if (demo) {
  const errors = [];
  const d = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  d.on("pageerror", (e) => errors.push(String(e)));
  await d.goto(demo);
  await d.waitForFunction(() => document.body.dataset.ready === "1");
  // The sample message must lose its email and phone before it's "sent".
  const sent = await d.locator(".sent .claude").innerText();
  if (sent.includes("@") || !sent.includes("[email]") || !sent.includes("[phone]")) throw new Error(`redaction failed: ${sent}`);
  await d.locator("#try").screenshot({ path: `${out}/play-redact.png` });
  await d.getByRole("button", { name: "Injection attempt" }).click();
  if (!(await d.locator(".checks .warn").count())) throw new Error("injection not flagged");
  await d.locator("#play").click();
  await d.waitForFunction(() => document.getElementById("held").textContent.startsWith("Done"), null, { timeout: 15000 });
  const screen = await d.locator("#screen").innerText();
  if (screen.includes("@") || !screen.includes("[email]")) throw new Error(`stream redaction failed: ${screen}`);
  await d.locator("#stream").screenshot({ path: `${out}/play-stream.png` });
  for (let i = 0; i < 12; i++) await d.locator("#send").click();
  if ((await d.locator(".hit.no").count()) !== 2) throw new Error("rate limit should refuse 2 of 12");
  await d.locator("#limits").screenshot({ path: `${out}/play-limits.png` });
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("demo page checks passed");
}

await browser.close();
