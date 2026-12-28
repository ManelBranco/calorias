import { test } from "node:test";
import assert from "node:assert/strict";
import { dayGoals, isComplete, streakInfo, habitsOn, normalizeHabit, normalizeCheck, lastDays, RESTORES_PER_MONTH, habitToRow, rowToHabit } from "../js/today/streakModel.js";

const T = "2026-12-19"; // sábado
const D = (date, kind = "complete") => ({ date, complete: kind === "complete", rest: kind === "rest", restored: kind === "restored" });

test("hábitos: só nos dias escolhidos", () => {
  const h = [normalizeHabit({ id: "a", name: " Ler  10 min ", days: 1 << 6 }), normalizeHabit({ id: "b", name: "Treinar", days: 1 << 1 })];
  assert.equal(h[0].name, "Ler 10 min");
  assert.deepEqual(habitsOn(h, T).map(x => x.id), ["a"]);
  assert.equal(normalizeHabit({ id: "c", name: "  " }), null);
  assert.equal(normalizeHabit({ id: "c", name: "x", days: 0 }).days, 127);
});

test("objetivos: tudo feito acende; aulas não contam", () => {
  const plan = [{ canToggle: false, done: false }, { canToggle: true, done: true }];
  const base = { today: T, plan, habits: [normalizeHabit({ id: "a", name: "Ler" })], glasses: 8, waterGoal: 8, foodLogged: true };
  assert.equal(isComplete(dayGoals(base)), false);
  assert.equal(isComplete(dayGoals({ ...base, checks: [normalizeCheck({ habitId: "a", date: T })] })), true);
  assert.equal(isComplete(dayGoals({ ...base, checks: [normalizeCheck({ habitId: "a", date: T, done: false })] })), false);
});

test("objetivos: água e diário podem sair, mas nunca fica um dia vazio", () => {
  assert.deepEqual(dayGoals({ today: T, useWater: false, useFood: false }).map(g => g.kind), ["food"]);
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
