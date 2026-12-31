import { test } from "node:test";
import assert from "node:assert/strict";
import { dayGoals, isComplete, streakInfo, habitsOn, normalizeHabit, normalizeCheck, lastDays, RESTORES_PER_MONTH, habitToRow, rowToHabit, dayScore, emptyDays, splitHabit } from "../js/today/streakModel.js";

const T = "2026-12-19"; // sábado
const D = (date, kind = "complete") => ({ date, complete: kind === "complete", rest: kind === "rest", restored: kind === "restored" });

test("hábitos: só nos dias escolhidos", () => {
  const h = [normalizeHabit({ id: "a", name: " Ler  10 min ", days: 1 << 6 }), normalizeHabit({ id: "b", name: "Treinar", days: 1 << 1 })];
  assert.equal(h[0].name, "Ler 10 min");
  assert.deepEqual(habitsOn(h, T).map(x => x.id), ["a"]);
  assert.equal(normalizeHabit({ id: "c", name: "  " }), null);
  assert.equal(normalizeHabit({ id: "c", name: "x", days: 0 }).days, 127);
});

test("objetivos: acende com 70%; aulas não contam", () => {
  const plan = [{ canToggle: false, done: false }, { canToggle: true, done: true }];
  const base = { today: T, plan, habits: ["a", "b"].map(id => normalizeHabit({ id, name: "Ler" })), glasses: 8, waterGoal: 8, foodLogged: true };
  assert.equal(isComplete(dayGoals(base)), false);
  assert.equal(isComplete(dayGoals({ ...base, checks: [normalizeCheck({ habitId: "a", date: T })] })), true);
  assert.equal(isComplete(dayGoals({ ...base, checks: [normalizeCheck({ habitId: "a", date: T, done: false })] })), false);
});

test("objetivos: água e diário podem sair, e um dia pode não pedir nada", () => {
  assert.deepEqual(dayGoals({ today: T, useWater: false, useFood: false }), []);
  assert.deepEqual(dayGoals({ today: T, useFood: false }).map(g => g.kind), ["water"]);
  assert.equal(isComplete([]), false);
});

test("chama: conta dias seguidos e hoje por fazer não a apaga", () => {
  const days = [D("2026-12-17"), D("2026-12-18")];
  assert.equal(streakInfo(days, T).count, 2);
  assert.equal(streakInfo(days, T).litToday, false);
  assert.equal(streakInfo([...days, D(T)], T).count, 3);
  assert.equal(streakInfo([], T).count, 0);
  assert.equal(streakInfo([], T).recover, null);
});

test("chama: descanso mantém sem somar", () => {
  const s = streakInfo([D("2026-12-16"), D("2026-12-17", "rest"), D("2026-12-18")], T);
  assert.equal(s.count, 2);
  assert.equal(streakInfo([D("2026-12-18"), D(T, "rest")], T).litToday, true);
});

test("chama: um dia falhado apaga-a e pode ser recuperado", () => {
  const days = [D("2026-12-15"), D("2026-12-16"), D("2026-12-17")];
  const s = streakInfo(days, T);
  assert.equal(s.count, 0);
  assert.deepEqual(s.recover, { dates: ["2026-12-18"], count: 3, possible: true });
  const after = streakInfo([...days, D("2026-12-18", "restored")], T);
  assert.equal(after.count, 3);
  assert.equal(after.restoresLeft, 3);
  assert.equal(after.recover, null);
});

test("chama: a oferta continua depois de voltar a acender", () => {
  const s = streakInfo([D("2026-12-16"), D("2026-12-18"), D(T)], T);
  assert.equal(s.count, 2);
  assert.deepEqual(s.recover, { dates: ["2026-12-17"], count: 3, possible: true });
});

test("chama: 4 recuperações por mês, contadas no mês do dia falhado", () => {
  const used = ["2026-12-02", "2026-12-04", "2026-12-06", "2026-12-08"].map(d => D(d, "restored"));
  const s = streakInfo([...used, D("2026-12-17")], T);
  assert.equal(s.restoresLeft, 0);
  assert.equal(s.recover.possible, false);
  assert.equal(streakInfo([...used, D("2026-12-30")], "2027-01-01").recover.possible, false);
  assert.equal(streakInfo([...used, D("2026-12-31")], "2027-01-02").recover.possible, true);
});

test("chama: falhas longas ou antigas já não se recuperam", () => {
  assert.equal(streakInfo([D("2026-12-13")], T).recover, null); // 5 dias
  assert.equal(streakInfo([D("2026-12-14")], T).recover.dates.length, RESTORES_PER_MONTH);
  const old = [D("2026-12-09"), ...["11", "12", "13", "14", "15", "16", "17", "18"].map(d => D(`2026-12-${d}`))];
  assert.equal(streakInfo(old, T).recover, null);
});

test("últimos dias: 7, com hoje no fim", () => {
  const l = lastDays([D("2026-12-18", "rest")], T);
  assert.equal(l.length, 7);
  assert.deepEqual(l.slice(-2).map(x => x.status), ["rest", "open"]);
});

test("hábitos: intervalo de datas", () => {
  const h = normalizeHabit({ id: "a", name: "Ler", startDate: "2026-12-01", endDate: "2026-12-31" });
  assert.deepEqual(["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01"].map(d => habitsOn([h], d).length), [0, 1, 1, 0]);
  assert.equal(habitsOn([normalizeHabit({ id: "b", name: "Ler", startDate: "2026-12-01" })], "2030-01-01").length, 1);
  assert.equal(normalizeHabit({ id: "c", name: "x", startDate: "2026-12-10", endDate: "2026-12-01" }).endDate, null);
  // Hábitos antigos, sem datas, continuam para sempre; ida e volta à conta mantém as datas.
  assert.equal(normalizeHabit({ id: "d", name: "x" }).startDate, null);
  assert.deepEqual(rowToHabit(habitToRow(h, "u")), h);
});

test("pontuação: tarefas e hábitos valem um cada; água, comida e corrida também", () => {
  const goals = (done, water) => [{ kind: "tasks", total: 5, done }, { kind: "habits", total: 3, done: 3 }, { kind: "water", total: 8, done: water }, { kind: "food", total: 1, done: 1 }];
  assert.deepEqual(dayScore(goals(2, 7)), { done: 6, total: 10, percent: 60, need: 1, lit: false });
  assert.deepEqual(dayScore(goals(3, 7)), { done: 7, total: 10, percent: 70, need: 0, lit: true });
  assert.equal(dayScore([]).lit, false);
});

test("um evento semanal não conta para a chama e um dia tirado também não", () => {
  const event = normalizeHabit({ id: "e", name: "Jantar", startTime: "20:00", endTime: "21:00", event: true });
  const task = normalizeHabit({ id: "t", name: "Treinar" });
  const base = { today: T, habits: [event, task], useWater: false, useFood: false };
  assert.deepEqual(dayGoals(base), [{ kind: "habits", total: 1, done: 0 }]);
  assert.deepEqual(dayGoals({ ...base, checks: [normalizeCheck({ habitId: "t", date: T, skipped: true })] }), []);
});

test("dias sem nada para fazer não apagam a chama", () => {
  const days = [D("2026-12-15")];
  assert.deepEqual(emptyDays(days, T, () => false), ["2026-12-18", "2026-12-17", "2026-12-16"]);
  assert.deepEqual(emptyDays(days, T, d => d === "2026-12-17"), ["2026-12-18", "2026-12-16"]);
  assert.deepEqual(emptyDays([], T, () => false), []);
});

test("mudar os dias de um hábito não mexe no passado e leva as marcas de hoje em diante", () => {
  const old = normalizeHabit({ id: "a", name: "Treinar", days: 62, startDate: "2026-12-01" });
  const checks = [["2026-12-18", {}], [T, {}], ["2026-12-21", { skipped: true }]].map(([date, f]) => normalizeCheck({ habitId: "a", date, ...f }));
  const s = splitHabit(old, { ...old, days: 6 }, checks, T, "b");
  assert.deepEqual([s.old.endDate, s.old.days, s.next.id, s.next.startDate, s.next.days], ["2026-12-18", 62, "b", T, 6]);
  assert.deepEqual(s.checks.map(c => [c.key, c.done, c.skipped]), [[`b|${T}`, true, false], ["b|2026-12-21", false, true]]);
  assert.equal(splitHabit(old, { ...old, name: "x" }, checks, T, "b"), null);
  assert.equal(splitHabit({ ...old, startDate: T }, { ...old, startDate: T, days: 6 }, checks, T, "b"), null);
});
