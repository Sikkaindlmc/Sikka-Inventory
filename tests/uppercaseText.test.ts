import test from "node:test";
import assert from "node:assert/strict";
import { isUppercaseTextExempt, uppercaseTextKeepingSelection } from "../src/lib/uppercaseText";

test("uppercases text without moving a caret in the middle of the value", () => {
  assert.deepEqual(uppercaseTextKeepingSelection("up16 ab 1234", 5, 5), {
    value: "UP16 AB 1234",
    start: 5,
    end: 5
  });
});

test("preserves a selected range and accounts for uppercase character expansion", () => {
  assert.deepEqual(uppercaseTextKeepingSelection("aßcd", 1, 2), {
    value: "ASSCD",
    start: 1,
    end: 3
  });
});

test("keeps credential, search and URL fields exempt, including a revealed password", () => {
  for (const identity of ["username", "login-id", "email", "password", "current-password", "Search users", "website URL"]) {
    assert.equal(isUppercaseTextExempt(identity), true);
  }
  assert.equal(isUppercaseTextExempt("Truck No."), false);
  assert.equal(isUppercaseTextExempt("Vehicle Number", "search"), true);
  assert.equal(isUppercaseTextExempt("Full Name", "", "off"), true);
});
