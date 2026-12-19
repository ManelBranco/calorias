import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_GLASSES, normalizeWaterDay, validateWater, glassesOn, waterToRow, rowToWater } from "../js/today/waterModel.js";
import { mergeCollection } from "../js/sync/merge.js";

test("água: limites e valores inválidos", () => {
  assert.deepEqual(normalizeWaterDay({ date: "2026-12-20", glasses: 99 }), { date: "2026-12-20", glasses: 60, ml: 250 });
  assert.equal(normalizeWaterDay({ date: "2026-12-20", glasses: -1 }).glasses, 0);
  assert.equal(normalizeWaterDay({ date: "ontem", glasses: 2 }), null);
  assert.equal(normalizeWaterDay({ date: "2026-12-20", glasses: "x" }), null);
  assert.equal(normalizeWaterDay(null), null);
});

test("água: um registo por dia e zero por omissão", () => {
  const w = validateWater([{ date: "2026-12-20", glasses: 2 }, { date: "2026-12-20", glasses: 5 }, "lixo"]);
  assert.deepEqual(w, [{ date: "2026-12-20", glasses: 5, ml: 250 }]);
  assert.equal(glassesOn(w, "2026-12-20"), 5);
  assert.equal(glassesOn(w, "2026-12-21"), 0);
  assert.deepEqual(validateWater(undefined), []);
});

test("água: ida e volta à base de dados", () => {
  const day = { date: "2026-12-20", glasses: 3, ml: 330 };
  assert.deepEqual(waterToRow(day, "u"), { user_id: "u", log_date: "2026-12-20", glasses: 3, glass_ml: 330 });
  assert.deepEqual(rowToWater(waterToRow(day, "u")), day);
});

test("água: no login, o dia por enviar vence o da conta", () => {
  const { merged } = mergeCollection({
    remote: [{ date: "a", glasses: 1 }, { date: "b", glasses: 2 }], local: [{ date: "a", glasses: 4 }],
    ownerIsNull: false, pendingIds: new Set(["a"]), key: "date",
  });
  assert.deepEqual(merged, [{ date: "b", glasses: 2 }, { date: "a", glasses: 4 }]);
});

test("água: o limite de copos é o mesmo da tabela", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261221100000_habits_streak.sql", import.meta.url), "utf8");
  assert.ok(sql.includes(`check (glasses between 0 and ${MAX_GLASSES})`));
});
