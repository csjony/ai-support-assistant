// Screenshots for the demo page. Needs two running copies of the app: one normal (no API
// key, so nothing is sent) and one started with DAILY_BUDGET_USD=0.
//   node .github/scripts/shots.mjs <app url> <app with spent budget url> <out dir>
import { chromium } from "playwright";

const [app, spent, out] = process.argv.slice(2);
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

await browser.close();
