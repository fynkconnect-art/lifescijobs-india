import assert from "node:assert/strict";
import { test } from "node:test";
import { indiaDateKey } from "../lib/india-date";

test("uses the India calendar date across UTC midnight boundaries", () => {
  assert.equal(indiaDateKey(new Date("2026-11-29T18:29:59.999Z")), "2026-11-29");
  assert.equal(indiaDateKey(new Date("2026-11-29T18:30:00.000Z")), "2026-11-30");
});
