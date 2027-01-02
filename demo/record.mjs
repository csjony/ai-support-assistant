// Turns an evals run into the demo page's answers: the cases marked "demo", and only if they pass.
//   node demo/record.mjs <answers file from evals/run.mjs> <model name> > recorded.json
import { readFileSync } from "node:fs";
import { problems } from "../evals/check.mjs";

const [file, model] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(new URL("../evals/cases.json", import.meta.url), "utf8")).filter((c) => c.demo);
const all = JSON.parse(readFileSync(file, "utf8"));
const answers = cases.map((c) => {
  const found = all.find((a) => a.question === c.question);
  const wrong = problems(c, found.answer);
  if (wrong.length) throw new Error(`"${c.question}" ${wrong.join("; ")}`);
  return found;
});
console.log(JSON.stringify({ model, recordedAt: new Date().toISOString().slice(0, 10), answers }, null, 2));
