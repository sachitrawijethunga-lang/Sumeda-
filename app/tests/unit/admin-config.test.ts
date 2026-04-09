import test from "node:test";
import assert from "node:assert/strict";
import { applyVisibleVitalsDependencyRules } from "../../lib/admin-config.ts";

test("BMI is disabled when height is disabled", () => {
  const result = applyVisibleVitalsDependencyRules({
    height: false,
    weight: true,
    bmi: true,
  });

  assert.equal(result.bmi, false);
});

test("BMI is disabled when weight is disabled", () => {
  const result = applyVisibleVitalsDependencyRules({
    height: true,
    weight: false,
    bmi: true,
  });

  assert.equal(result.bmi, false);
});

test("BMI stays enabled when height and weight are enabled", () => {
  const result = applyVisibleVitalsDependencyRules({
    height: true,
    weight: true,
    bmi: true,
  });

  assert.equal(result.bmi, true);
});
