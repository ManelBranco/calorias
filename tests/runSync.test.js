import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planToRow, runToRow, normalizePlan, normalizeRun } from "../js/run/runModel.js";
import { dayGoals, isComplete } from "../js/today/streakModel.js";
import { dayPlan } from "../js/today/todayModel.js";
import { buildDemoState } from "../js/admin/demoData.js";
import { runEvents } from "../js/agenda/calendarSources.js";
import { morningMessages } from "../js/today/morningModel.js";

const sql = readFileSync(new URL("../supabase/migrations/20261231120000_run.sql", import.meta.url), "utf8");
const columns = name => {
  const body = sql.split(`create table public.${name} (`)[1].split("\n);")[0];
  return [...body.matchAll(/^ {2}([a-z_]+) (?:uuid|numeric|int|date|text|boolean|timestamptz)/gm)].map(m => m[1]);
};
const plan = normalizePlan({ id: "p", goalKm: 10, nowKm: 5, nowMin: 40, perWeek: 3, startDate: "2027-01-04" });
const run = normalizeRun({ id: "r", date: "2027-01-04", km: 3, secs: 1500 });

test("as linhas enviadas têm só colunas que existem na tabela", () => {
  assert.deepEqual(Object.keys({ ...planToRow(plan, "u"), updated_at: "" }).sort(), columns("run_plans").sort());
  assert.deepEqual(Object.keys({ ...runToRow(run, "u"), updated_at: "" }).sort(), columns("runs").sort());
});

test("chama: a corrida só conta quando está marcada e pode sair", () => {
  const base = { today: "2027-01-04", useWater: false, foodLogged: true };
  assert.equal(isComplete(dayGoals(base)), true);
  assert.equal(isComplete(dayGoals({ ...base, run: { done: false } })), false);
  assert.equal(isComplete(dayGoals({ ...base, run: { done: true } })), true);
  assert.equal(isComplete(dayGoals({ ...base, run: { done: false }, useRun: false })), true);
});

test("Hoje e Agenda: corridas de outros dias ficam de fora e não são tarefas", () => {
  const plano = dayPlan({ now: new Date(2027, 0, 4, 9), runs: [{ kind: "easy", date: "2027-01-04", title: "Corrida leve", detail: "3 km" }, { kind: "long", date: "2027-01-09", title: "x" }] });
  assert.equal(plano.length, 1);
  assert.equal(plano[0].canToggle, false);
  const events = runEvents({ runs: [{ id: "r", date: "2027-01-04", title: "Corrida" }], planned: [{ date: "2027-01-09", title: "Longa" }] });
  assert.deepEqual(events.map(e => e.title), ["✓ Corrida", "Longa"]);
});

test("aviso da manhã fala da corrida do dia", () => {
  const [first] = morningMessages({ now: new Date(2027, 0, 4, 6), morning: { on: true, mode: "fixed", time: "08:00" }, settings: {}, runs: [{ date: "2027-01-04", km: 3.5 }] });
  assert.match(first.body, /orrida de 3,5 km/);
});

test("demonstração: plano e corridas válidos", () => {
  const { run: demo } = buildDemoState({}, "2027-01-20");
  assert.ok(demo.plans.every(normalizePlan) && demo.runs.every(normalizeRun));
});
