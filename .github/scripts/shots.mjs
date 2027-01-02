// Screenshots for the README, and a check of the built demo. Needs the demo page and a copy of
// the app started with DAILY_BUDGET_USD=0.
//   node .github/scripts/shots.mjs <app with spent budget url> <out dir> <demo url>
import { chromium } from "playwright";
import axe from "axe-core";

const [spent, out, demo] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];
const open = async (url, viewport) => {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  return page;
};
/** Fails on accessibility faults, and on a page wider than its window. */
const audit = async (page, name) => {
  await page.evaluate(axe.source);
  const { violations } = await page.evaluate(() => window.axe.run({ resultTypes: ["violations"] }));
  for (const v of violations) errors.push(`${name}: ${v.id} at ${v.nodes.map((n) => n.target).join(", ")}`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) errors.push(`${name}: ${over}px wider than the window`);
};
const PHONE = { width: 390, height: 844 };
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};

// The real app, once the day's budget is spent: a polite reply, and no call to the model.
const app = await open(spent, { width: 1100, height: 760 });
await app.getByPlaceholder("Type your question").fill("Can I get a refund for last month?");
await app.keyboard.press("Enter");
await app.locator(".error").waitFor();
await app.screenshot({ path: `${out}/budget.png` });
await audit(app, "app");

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
await audit(chat, "chat");

// Stopping an answer gives the question back and lets the conversation go on.
await chat.getByPlaceholder("Type your question").fill("How long do deleted files stay in the trash?");
await chat.keyboard.press("Enter");
await chat.getByRole("button", { name: "Stop the answer" }).click();
await chat.getByText("Stopped by you").waitFor();
await chat.getByRole("button", { name: "Start over" }).click();
await chat.getByRole("button", { name: "Can I get a refund?" }).click();
await chat.getByText("Answer checked, priced and logged").waitFor({ timeout: 20000 });

// On a phone.
const phone = await open(demo, PHONE);
await phone.getByRole("button", { name: "How much is the Team plan for five people?" }).click();
await phone.getByText("Answer checked, priced and logged").waitFor({ timeout: 20000 });
await audit(phone, "chat on a phone");
await phone.screenshot({ path: `${out}/phone.png` });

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

await audit(d, "guardrails");
const small = await open(`${demo}guardrails.html`, PHONE);
await small.waitForFunction(() => document.body.dataset.ready === "1");
await audit(small, "guardrails on a phone");
await small.screenshot({ path: `${out}/phone-guardrails.png`, fullPage: true });

await browser.close();
expect(errors.length === 0, errors.join("\n"));
console.log("demo checks passed");
