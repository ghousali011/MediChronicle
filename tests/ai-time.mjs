import assert from "node:assert/strict";
import test from "node:test";
import {
  attemptLimit,
  remainingAttempt,
  generationBudget,
  documentBudget,
} from "../lib/ai-time.ts";

test("AI attempt limits and shared deadline", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10000 });
  const deadline = Date.now() + generationBudget;
  for (const [task, ms] of Object.entries({
    Lab: 120000,
    Prescription: 120000,
    Summary: 60000,
    Specialty: 60000,
    Question: 30000,
  })) {
    assert.equal(attemptLimit(task), ms);
    assert.equal(
      remainingAttempt(task, deadline),
      Math.min(ms, generationBudget),
    );
  }
  const docDeadline = Date.now() + documentBudget;
  assert.equal(remainingAttempt("Lab", docDeadline), 120000);
  t.mock.timers.tick(60500);
  assert.equal(remainingAttempt("Lab", deadline), 34500);
  t.mock.timers.tick(34500);
  assert.equal(remainingAttempt("Lab", deadline), 0);
  t.mock.timers.tick(25000);
  assert.equal(remainingAttempt("Prescription", docDeadline), 120000);
  t.mock.timers.tick(120000);
  assert.equal(remainingAttempt("Lab", docDeadline), 30000);
});
