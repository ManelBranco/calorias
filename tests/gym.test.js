import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EX, exercise } from "../js/gym/gymData.js";
import {
  normalizeWorkout, normalizeLog, normalizeMeasure, normalizePrefs, normalizeSession, workoutToRow, logToRow, measureToRow, prefsToRow,
  rowToWorkout, rowToLog, plannedWorkouts, gymDaysFrom, mergeGymDays, withWeeks, advise, groupSets, liftLog, recordOf, beaten, looksWrong, records, habits, doneFirst, sided, canSplit, flip, vol, stepOf,
} from "../js/gym/gymModel.js";
import { gymEvents } from "../js/agenda/calendarSources.js";
import { dayPlan } from "../js/today/todayModel.js";
import { itemsBetween } from "../js/today/areasModel.js";
import { morningMessages } from "../js/today/morningModel.js";
import { buildDemoState } from "../js/admin/demoData.js";

const sql = readFileSync(new URL("../supabase/migrations/20270101100000_gym.sql", import.meta.url), "utf8");
const columns = name => [...sql.split(`create table public.${name} (`)[1].split("\n);")[0]
  .matchAll(/^ {2}([a-z_]+) (?:uuid|numeric|int|date|text|time|jsonb|smallint|timestamptz)/gm)].map(m => m[1]).sort();
const keys = row => Object.keys({ ...row, updated_at: "" }).sort();

// 2027-01-04 é segunda.
const push = normalizeWorkout({ id: "w1", name: "Push", days: [0, 3], time: "14:00", createdAt: "2027-01-01T10:00:00Z", ex: [{ id: "supino", n: 3, rest: 90, kg: 60, reps: 8 }] });
const log = (date, sets, extra = {}) => normalizeLog({ id: `l${date}`, workoutId: "w1", name: "Push", date, min: 50, createdAt: `${date}T15:00:00Z`, list: [{ id: "supino", sets }], ...extra });
const three = (kg, reps, more) => Array.from({ length: 3 }, () => ({ kg, reps, ...more }));

test("ginásio: as linhas enviadas têm só colunas que existem na tabela", () => {
  assert.deepEqual(keys(workoutToRow(push, "u")), columns("gym_workouts"));
  assert.deepEqual(keys(logToRow(log("2027-01-04", three(60, 8)), "u")), columns("gym_logs"));
  assert.deepEqual(keys(measureToRow(normalizeMeasure({ id: "m", kind: "cintura", date: "2027-01-04", value: 83 }), "u")), columns("body_measures"));
  assert.deepEqual(keys(prefsToRow(normalizePrefs(null), "u")), columns("gym_prefs"));
});

test("ginásio: o que vai à base de dados volta igual", () => {
  const done = log("2027-01-04", [{ kg: 20, reps: 8, warm: true }, ...three(62.5, 8, { rir: 2 })]);
  assert.deepEqual(rowToWorkout({ ...workoutToRow(push, "u"), start_time: "14:00:00" }), push);
  assert.deepEqual(rowToLog(logToRow(done, "u")), done);
  assert.equal(done.list[0].n, 3);
});

test("ginásio: dados estranhos não estragam nada", () => {
  assert.equal(normalizeWorkout({ id: "a", name: "", ex: push.ex }), null);
  assert.equal(normalizeLog({ id: "a", name: "x", date: "2027-01-04", list: [{ id: "supino", sets: [{ kg: 10, reps: 0 }] }] }), null);
  assert.equal(normalizeLog({ id: "a", name: "x", date: "2027-01-04", list: [{ id: "<img>", sets: three(1, 1) }] }), null);
  assert.equal(normalizeSession({ t0: "x" }), null);
  assert.equal(exercise("ja-nao-existe").name, "ja-nao-existe");
  assert.deepEqual(normalizePrefs({ goals: { peito: 99 }, prio: ["nada"] }).prio, []);
  assert.ok(Object.keys(EX).every(id => /^[\w-]{1,60}$/.test(id)));
});

test("ginásio: marcados só de hoje em diante e nunca o que já está feito", () => {
  const range = { workouts: [push], today: "2027-01-04", start: "2026-12-28", end: "2027-01-12" };
  assert.deepEqual(plannedWorkouts({ ...range, logs: [] }).map(w => w.date), ["2027-01-04", "2027-01-07", "2027-01-11"]);
  assert.deepEqual(plannedWorkouts({ ...range, logs: [log("2027-01-04", three(60, 8))] }).map(w => w.date), ["2027-01-07", "2027-01-11"]);
});

test("ginásio: a Corrida fica a saber os dias de pernas", () => {
  const legs = normalizeWorkout({ id: "w2", name: "Pernas", days: [4], ex: [{ id: "prensa", n: 4 }, { id: "ext-perna", n: 4 }] });
  assert.equal(gymDaysFrom([push, legs]), "gnnglnn");
  // O dia de pernas marcado à mão na Corrida fica.
  assert.equal(mergeGymDays("nnnnlnn", gymDaysFrom([]), gymDaysFrom([push])), "gnnglnn");
});

test("ginásio: Agenda, Hoje, áreas e aviso da manhã mostram o treino", () => {
  const planned = plannedWorkouts({ workouts: [push], logs: [], today: "2027-01-04", start: "2027-01-04", end: "2027-01-05" });
  const [done, next] = gymEvents({ logs: [log("2027-01-02", three(60, 8))], planned });
  assert.equal(done.title, "✓ Push");
  assert.equal(gymEvents({ logs: [log("2027-01-02", three(60, 8), { time: "02:30" })] })[0].allDay, true);
  assert.deepEqual([done.allDay, next.allDay, next.start], [true, false, "2027-01-04T14:00:00"]);
  assert.deepEqual(next.extendedProps, { source: "gym", id: "w1", date: "2027-01-04", done: false });
  const plan = dayPlan({ now: new Date(2027, 0, 4, 9), gym: [{ id: "w1", date: "2027-01-04", title: "Push", time: "14:00" }] });
  assert.deepEqual([plan[0].source, plan[0].time, plan[0].canToggle], ["gym", "14:00", false]);
  assert.equal(itemsBetween({ start: "2027-01-04", end: "2027-01-10", today: "2027-01-04", gym: planned })[0].area, "body");
  const [first] = morningMessages({ now: new Date(2027, 0, 4, 6), morning: { on: true, mode: "fixed", time: "08:00" }, settings: {}, gym: planned });
  assert.match(first.body, /Push/);
});

test("ginásio: há sempre uma sugestão de peso", () => {
  const e = push.ex[0], tip = logs => advise(e, withWeeks(logs, "2027-01-07"), "2027-01-07");
  assert.equal(tip([]).sets[0].kg, 60);
  assert.equal(tip([log("2027-01-04", three(60, 8, { rir: 2 }))]).sets[0].kg, 62.5);
  assert.equal(tip([log("2027-01-04", three(60, 8, { rir: 0 }))]).sets[0].kg, 60);
  assert.equal(tip([log("2027-01-04", three(60, 6))]).sets[0].kg, 60);
  assert.ok(tip([log("2026-12-10", three(60, 8))]).sets[0].kg < 60);
  for (const id of Object.keys(EX)) assert.equal(advise({ id, n: 3, rest: 90, kg: 20, reps: 10 }, [], "2027-01-07").sets.length, 3);
});

test("ginásio: primeiro os exercícios já feitos", () => {
  const day = (date, ...ids) => log(date, [], { list: ids.map(id => ({ id, sets: [{ kg: 20, reps: 8 }] })) });
  const h = habits([day("2027-01-04", "supino", "dips"), day("2026-12-28", "dips", "romeno"), { date: "2027-01-05", list: [{ id: "supino", sets: [{ kg: 20, reps: 8, warm: true }] }] }]);
  assert.deepEqual(h.dips, { date: "2027-01-04", n: 2 });
  assert.equal(h.supino.date, "2027-01-04", "só aquecimento não conta");
  const l = ["pux", "romeno", "supino", "elev", "dips"].map(id => ({ id }));
  assert.deepEqual(doneFirst(l, h).map(e => e.id), ["dips", "supino", "romeno", "pux", "elev"]);
});

test("ginásio: um lado de cada vez", () => {
  const plan = { id: "press-disc", n: 3, rest: 90, kg: 40, reps: 10 }, old = [log("2027-01-04", [], { list: [{ id: "press-disc", sets: [{ kg: 50, reps: 10 }] }] })];
  const one = flip(plan, old);
  assert.deepEqual([one.id, one.kg, sided(one.id), sided(plan.id)], ["press-disc--1", 25, true, false]);
  assert.equal(flip(one, []).id, "press-disc");
  assert.equal(flip(one, []).kg, 50);
  assert.equal(flip({ ...plan, id: "lat-hal", kg: 8 }, []).kg, 8, "cada halter já era de uma mão");
  assert.equal(advise(one, old, "2027-01-07").dir, "new", "os dois lados não contam para a sugestão de um lado");
  assert.equal(recordOf(one.id, old), null);
  const s = [{ kg: 20, reps: 10 }];
  assert.deepEqual([vol({ id: "press-disc", sets: s }), vol({ id: "press-disc--1", sets: s }), vol({ id: "lat-hal--1", sets: s })], [200, 400, 200]);
  assert.equal(normalizeLog({ id: "x", date: "2027-01-04", name: "A", list: [{ id: one.id, sets: s }] }).list[0].id, one.id);
  assert.deepEqual([sided("d0192"), canSplit("d0192"), canSplit("passadeira"), stepOf("prensa"), stepOf("prensa--1")], [true, false, false, 5, 2.5]);
  assert.ok(habits([log("2027-01-04", [], { list: [{ id: one.id, sets: s }] })])["press-disc"], "na pesquisa conta como já feito");
});

test("ginásio: recordes", () => {
  const old = [log("2027-01-04", three(60, 8)), log("2026-12-28", [{ kg: 90, reps: 1, warm: true }, { kg: 70, reps: 3 }])];
  const now = (...sets) => beaten({ id: "supino", sets: sets.map(([kg, reps, x]) => ({ kg, reps, ok: true, ...x })) }, old);
  assert.deepEqual([recordOf("supino", old).s.kg, recordOf("supino", old).date], [70, "2026-12-28"]);
  assert.equal(now([70, 3]), null, "igualar não é bater");
  assert.equal(now([70, 4]).type, "peso");
  assert.equal(now([72.5, 1]).type, "peso");
  assert.equal(now([65, 8]).type, "forca");
  assert.equal(now([50, 20]), null, "muitas repetições não dão recorde de força");
  assert.equal(now([80, 5, { warm: true }]), null);
  assert.equal(now([80, 5, { ok: false }]), null);
  assert.equal(now([72.5, 3], [75, 2], [75, 2]).s.kg, 75);
  assert.equal(beaten({ id: "supino", sets: [{ kg: 60, reps: 8, ok: true }] }, []), null, "a primeira vez não é recorde");
  assert.equal(looksWrong({ kg: 625, reps: 8 }, "supino", old), true);
  assert.equal(looksWrong({ kg: 75, reps: 8 }, "supino", old), false);
  assert.equal(records(old)[0].best.kg, 70);
  // Sem peso contam as repetições; na prancha, os segundos.
  const free = (id, reps) => [log("2027-01-04", [], { list: [{ id, sets: [{ kg: 0, reps }] }] })];
  assert.equal(beaten({ id: "elev", sets: [{ kg: 0, reps: 9, ok: true }] }, free("elev", 8)).type, "peso");
  assert.equal(beaten({ id: "elev", sets: [{ kg: 5, reps: 5, ok: true }] }, free("elev", 8)).type, "peso");
  assert.equal(beaten({ id: "prancha-frente", sets: [{ kg: 0, reps: 50, ok: true }] }, free("prancha-frente", 60)), null);
});

test("ginásio: o aquecimento não conta e quem só ajuda conta metade", () => {
  const done = log("2027-01-04", [{ kg: 20, reps: 8, warm: true }, ...three(60, 8)]);
  const g = groupSets(done.list);
  assert.equal(g.peito, 3);
  assert.equal(g.triceps, 1.5);
  assert.equal(liftLog("supino", withWeeks([done], "2027-01-07")).length, 1);
});

test("ginásio: demonstração válida", () => {
  const { gym } = buildDemoState({}, "2027-01-20");
  assert.ok(gym.workouts.every(normalizeWorkout) && gym.logs.every(normalizeLog) && gym.measures.every(normalizeMeasure));
  assert.ok(gym.logs.length > 10);
  for (const x of [...gym.workouts.flatMap(w => w.ex), ...gym.logs.flatMap(l => l.list)]) assert.ok(EX[x.id], x.id);
});
