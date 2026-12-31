import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_STEPS, GOAL, appLink, normalizeStepDay, normalizeStepGoal, validateSteps, parseSteps, stepsOn, stepWeek, lateStepsCount, mergeRecent, stepsToRow, rowToSteps } from "../js/run/stepsModel.js";
import { dayGoals } from "../js/today/streakModel.js";
import { activityByDay } from "../js/today/todayModel.js";

const T = "2027-01-07";

test("passos: limites, valores inválidos e um registo por dia", () => {
  assert.deepEqual(normalizeStepDay({ date: T, steps: 8421.6 }), { date: T, steps: 8422 });
  assert.equal(normalizeStepDay({ date: T, steps: 999999 }).steps, MAX_STEPS);
  for (const steps of [-1, "x", null, "", undefined]) assert.equal(normalizeStepDay({ date: T, steps }), null);
  assert.equal(normalizeStepDay({ date: "ontem", steps: 3 }), null);
  assert.deepEqual(validateSteps([{ date: T, steps: 1 }, { date: T, steps: 2 }, null]), [{ date: T, steps: 2 }]);
  assert.deepEqual(validateSteps(undefined), []);
  assert.equal(stepsOn([{ date: T, steps: 2 }], "2027-01-06"), 0);
});

test("passos: o que a pessoa escreve à mão", () => {
  for (const s of ["8000", "8 000", "8.000", "8,000", " 8000 ", "8\u00a0000"]) assert.equal(parseSteps(s), 8000, s);
  assert.equal(parseSteps("0"), 0);
  for (const s of ["", "8 mil", "-5", "80.5", "1.2.3", "8.0000"]) assert.ok(Number.isNaN(parseSteps(s)), s);
});

test("passos: objetivo opcional, nunca inventado", () => {
  assert.equal(normalizeStepGoal(8000), 8000);
  for (const v of [null, "", 0, 499, MAX_STEPS + 1, NaN, 800.5, "x"]) assert.equal(normalizeStepGoal(v), null);
});

test("passos: os últimos 7 dias, com média só dos dias com passos", () => {
  const w = stepWeek([{ date: T, steps: 10000 }, { date: "2027-01-05", steps: 5000 }, { date: "2026-12-01", steps: 90000 }], T, 8000);
  assert.deepEqual(w.days.map(d => d.date.slice(8)), ["01", "02", "03", "04", "05", "06", "07"]);
  assert.deepEqual([w.average, w.line, w.days[6].share, w.days[6].reached, w.days[4].reached], [7500, 0.8, 1, true, false]);
  assert.deepEqual([stepWeek([], T, null).average, stepWeek([], T, null).line], [0, null]);
});

test("passos: o que chega do telemóvel não apaga o que está por enviar nem o que é antigo", () => {
  const local = [{ date: "2026-10-01", steps: 1 }, { date: "2027-01-06", steps: 50 }, { date: T, steps: 9 }];
  const out = mergeRecent(local, [{ date: "2027-01-06", steps: 70 }, { date: T, steps: 100 }], "2026-12-07", new Set([T]));
  assert.deepEqual(out, [{ date: "2026-10-01", steps: 1 }, { date: T, steps: 9 }, { date: "2027-01-06", steps: 70 }]);
});

test("passos: só contam para a chama com objetivo", () => {
  const base = { today: T, useWater: false, useFood: false, steps: 9000 };
  assert.deepEqual(dayGoals(base), []);
  assert.deepEqual(dayGoals({ ...base, stepGoal: 8000 }), [{ kind: "steps", total: 8000, done: 8000 }]);
  assert.deepEqual(dayGoals({ ...base, steps: 100, stepGoal: 8000 })[0].done, 100);
});

test("passos: os que chegam tarde só mexem num dia por acender e com o objetivo cumprido", () => {
  assert.equal(lateStepsCount([], T, 8000, 8000), true);
  assert.equal(lateStepsCount([{ date: T, complete: false }], T, 9000, 8000), true);
  assert.equal(lateStepsCount([{ date: T, complete: true }], T, 9000, 8000), false);
  assert.equal(lateStepsCount([], T, 7999, 8000), false);
  assert.equal(lateStepsCount([], T, 9000, null), false);
});

test("passos: no ano em dias só entram os dias com o objetivo cumprido", () => {
  const steps = [{ date: T, steps: 8000 }, { date: "2027-01-06", steps: 7999 }];
  assert.deepEqual([...activityByDay({ steps, stepGoal: 8000 }, T).keys()], [T]);
  assert.equal(activityByDay({ steps }, T).size, 0);
});

test("passos: ida e volta à base de dados, com os mesmos limites da tabela", () => {
  assert.deepEqual(rowToSteps(stepsToRow({ date: T, steps: 5 }, "u")), { date: T, steps: 5 });
  const sql = readFileSync(new URL("../supabase/migrations/20270102100000_steps.sql", import.meta.url), "utf8");
  assert.ok(sql.includes(`check (steps between 0 and ${MAX_STEPS})`));
  assert.ok(sql.includes(`check (step_goal between ${GOAL.min} and ${GOAL.max})`));
});

test("passos: a ligação só abre a app do Prumo e a app aceita-a", () => {
  assert.equal(appLink("ab12"), "intent://ligar?code=ab12#Intent;scheme=prumo;package=pt.prumo.app;end");
  const manifest = readFileSync(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
  assert.match(manifest, /android:scheme="prumo" android:host="ligar"/);
  assert.match(readFileSync(new URL("../android/app/build.gradle.kts", import.meta.url), "utf8"), /applicationId = "pt\.prumo\.app"/);
});
