// Heat fix 3 (build 41): decorative loops rest after IDLE_REST_MS without a touch (utils/idleTouch.ts).
import assert from "node:assert/strict";
import { test } from "node:test";

import { IDLE_REST_MS, touchedRecently } from "../../../utils/idleTouch.ts";

test("loops stay awake for 20 s after a touch, then rest", () => {
  assert.equal(IDLE_REST_MS, 20_000);
  assert.equal(touchedRecently(1000, 1000), true);
  assert.equal(touchedRecently(1000, 1000 + IDLE_REST_MS - 1), true);
  assert.equal(touchedRecently(1000, 1000 + IDLE_REST_MS), false);
  assert.equal(touchedRecently(1000, 1000 + 60_000), false);
  assert.equal(touchedRecently(1000, 1500, 400), false);
});
