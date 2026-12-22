import assert from "node:assert/strict";
import test from "node:test";
import { localResponse, urgentWarning } from "../lib/companion.ts";

test("urgent symptoms take the immediate local route in three languages", () => {
  for (const text of [
    "I can't breathe",
    "I have pain in my chest",
    "my tongue is swelling",
    "I think I am having a heart attack",
    "I overdosed",
    "I want to die",
    "seene mai bohat dard",
    "saans nhi aa rhi",
    "سینے میں شدید درد",
    "اچانک شدید سر درد",
    "سانس نہیں آ رہی",
  ]) {
    assert.match(localResponse(text), /emergency services|ایمرجنسی/, text);
  }
  for (const text of [
    "Give me my lab history",
    "Compare glucose",
    "What did I take for sore throat?",
    "Hi",
    "بخار",
  ])
    assert.equal(urgentWarning(text), "");
});
