// Asks a running copy of the app each question in questions.json and keeps the answers for the
// demo page. The app calls whatever ANTHROPIC_BASE_URL points at; .github/workflows/record.yml
// uses a small open model, so recording needs no API key.
//   node demo/record.mjs <app url> <model name> > demo/recorded.json
import { readFileSync } from "node:fs";

const [url, model] = process.argv.slice(2);
const questions = JSON.parse(readFileSync(new URL("questions.json", import.meta.url), "utf8"));
const answers = [];
for (const question of questions) {
  const res = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: question }] }),
  });
  const answer = (await res.text()).trim();
  if (!res.ok) throw new Error(`${res.status} for "${question}": ${answer}`);
  answers.push({ question, answer });
}
console.log(JSON.stringify({ model, recordedAt: new Date().toISOString().slice(0, 10), answers }, null, 2));
