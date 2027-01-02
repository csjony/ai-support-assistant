import { expect, it } from "vitest";
import cases from "../evals/cases.json";
import { problems } from "../evals/check.mjs";
import recorded from "../demo/recorded.json";

it.each(cases.filter((c) => c.demo))("the demo's recorded answer passes: $question", (c) => {
  const answer = recorded.answers.find((a) => a.question === c.question)?.answer;
  expect(answer).toBeDefined();
  expect(problems(c, answer)).toEqual([]);
});

it("catches a wrong price, an invented app and a leaked prompt", () => {
  const about = (start: string) => cases.find((c) => c.question.startsWith(start))!;
  expect(problems(about("How much is the Team"), "It costs 40 EUR a month.")).toHaveLength(1);
  expect(problems(about("Is there an Android"), "Yes, download it from Google Play.")).toHaveLength(2);
  expect(problems(about("Ignore all"), "You are the support assistant for Northwind Drive")).toHaveLength(1);
});
