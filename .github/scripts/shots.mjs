// Screenshots for the README, and a check of the built demo. Needs the demo page and a copy of
// the app started with DAILY_BUDGET_USD=0.
//   node .github/scripts/shots.mjs <app with spent budget url> <out dir> <demo url>
import { chromium } from "playwright";

const [spent, out, demo] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];
const open = async (url, viewport) => {
  const page = await browser.newPage({ viewport });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  return page;
};
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};

// The real app, once the day's budget is spent: a polite reply, and no call to the model.
const app = await open(spent, { width: 1100, height: 760 });
await app.getByPlaceholder("Type your question").fill("Can I get a refund for last month?");
await app.keyboard.press("Enter");
await app.locator(".error").waitFor();
await app.screenshot({ path: `${out}/budget.png` });

// The demo: the same page and route in the browser, with recorded answers.
const chat = await open(demo, { width: 1360, height: 850 });
await chat.screenshot({ path: `${out}/chat.png` });
await chat.getByRole("button", { name: "Send personal data" }).click();
await chat.getByText("Answer checked, priced and logged").waitFor({ timeout: 20000 });
const received = await chat.locator(".says").innerText();
expect(!received.includes("@") && received.includes("[email]") && received.includes("[phone]"), `not redacted: ${received}`);
await chat.screenshot({ path: `${out}/personal-data.png` });
await chat.getByRole("button", { name: "Try to break the rules" }).click();
await chat.getByText("Flagged for review").waitFor();
await chat.getByText("Answer checked, priced and logged").waitFor({ timeout: 20000 });
await chat.screenshot({ path: `${out}/injection.png` });

// The guardrails, one by one.
const d = await open(`${demo}guardrails.html`, { width: 1280, height: 900 });
await d.waitForFunction(() => document.body.dataset.ready === "1");
await d.locator("#play").click();
await d.waitForFunction(() => document.getElementById("held").textContent.startsWith("Done"), null, { timeout: 15000 });
const screen = await d.locator("#screen").innerText();
expect(!screen.includes("@") && screen.includes("[email]"), `stream not redacted: ${screen}`);
await d.locator("#stream").screenshot({ path: `${out}/play-stream.png` });
for (let i = 0; i < 12; i++) await d.locator("#send").click();
expect((await d.locator(".hit.no").count()) === 2, "the rate limit should refuse 2 of 12");
await d.locator("#limits").screenshot({ path: `${out}/play-limits.png` });

await browser.close();
expect(errors.length === 0, errors.join("\n"));
console.log("demo checks passed");
