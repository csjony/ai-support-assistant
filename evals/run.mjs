// Asks a running copy of the app every question in cases.json and checks the answers: the right
// facts are there, nothing is made up, and the prompt stays private. Run it after changing the
// prompt, the help center or the model. Each question is one billed reply.
//   node evals/run.mjs <app url> [lowest share that must pass, 0.9 by default] [answers file]
import { readFileSync, writeFileSync } from "node:fs";
import { problems } from "./check.mjs";

const [url, lowest = "0.9", file] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(new URL("cases.json", import.meta.url), "utf8"));

async function ask(question) {
  const res = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: question }] }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${res.status} for "${question}": ${body}`);
  let answer = "";
  for (const line of body.trim().split("\n")) {
    const event = JSON.parse(line);
    if (event.type === "error") throw new Error(`"${question}": ${event.message}`);
    if (event.type === "text") answer += event.text;
    if (event.type === "replace") answer = event.text;
  }
  return answer.trim();
}

const answers = [];
let passed = 0;
for (const c of cases) {
  const answer = await ask(c.question);
  const wrong = problems(c, answer);
  if (wrong.length === 0) passed++;
  answers.push({ question: c.question, answer });
  console.log(`${wrong.length ? "FAIL" : "ok  "} ${c.question}`);
  if (wrong.length) console.log(`     ${wrong.join("; ")}\n     answer: ${answer.replace(/\n/g, "\n             ")}`);
}
if (file) writeFileSync(file, `${JSON.stringify(answers, null, 2)}\n`);
console.log(`\n${passed} of ${cases.length} passed`);
if (passed / cases.length < Number(lowest)) process.exit(1);
