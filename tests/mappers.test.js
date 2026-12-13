process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import { profileToRow, rowToProfile } from "../js/supabase/mappers.js";

test("profileToRow usa macro_plan e ignora campos locais", () => {
  const row = profileToRow(
    { gender: "female", age: 25, weight: 60.5, height: 165, activity: "light", goal: "cutting", macroPlan: "lower", theme: "dark" },
    "u1"
  );
  assert.deepEqual(row, {
    id: "u1", gender: "female", age: 25, weight: 60.5, height: 165,
    activity: "light", goal: "cutting", macro_plan: "lower",
  });
});

test("rowToProfile converte macro_plan e números", () => {
  const profile = rowToProfile({
    id: "u1", gender: "male", age: "30", weight: "78", height: "178",
    activity: "moderate", goal: "maintain", macro_plan: "higher", theme: "dark", updated_at: "2026-01-01",
  });
  assert.equal(profile.macroPlan, "higher");
  assert.equal("macro_plan" in profile, false);
  assert.equal(profile.age, 30);
  assert.equal(profile.weight, 78);
});
