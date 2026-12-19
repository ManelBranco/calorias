import { test } from "node:test";
import assert from "node:assert/strict";
import { weekRange, weekSummary, isSummaryDay } from "../js/today/weekModel.js";
import { morningMessages, normalizeMorning } from "../js/today/morningModel.js";

test("semana: segunda a domingo, e à segunda mostra a anterior", () => {
  assert.deepEqual(weekRange("2026-12-19"), { start: "2026-12-14", end: "2026-12-20" });
  assert.deepEqual(weekRange("2026-12-20"), { start: "2026-12-14", end: "2026-12-20" });
  assert.deepEqual(weekRange("2026-12-21"), { start: "2026-12-14", end: "2026-12-20" });
  assert.deepEqual(weekRange("2026-12-22"), { start: "2026-12-21", end: "2026-12-27" });
  assert.equal(isSummaryDay("2026-12-21"), true);
  assert.equal(isSummaryDay("2026-12-22"), false);
});

test("semana: soma só o que é da semana, também entre meses", () => {
  const s = weekSummary({
    items: [{ date: "2026-11-30", calories: 2000, price: 5 }, { date: "2026-12-01", calories: 1000, price: 2 }, { date: "2026-11-29", calories: 9999, price: 99 }],
    water: [{ date: "2026-12-01", glasses: 6, ml: 330 }],
    entries: [{ kind: "task", date: "2026-12-02", done: true }, { kind: "task", date: "2026-12-02", done: false }, { kind: "event", date: "2026-12-02" }],
    listItems: [{ dueDate: "2026-12-03", done: true }, { dueDate: null, done: true }],
    transactions: [{ kind: "expense", amount: 10.5, date: "2026-12-04" }, { kind: "income", amount: 500, date: "2026-12-04" }],
    auto: { diary: true, car: true },
    habits: [{ id: "h", days: 127 }], checks: [{ habitId: "h", date: "2026-12-01", done: true }, { habitId: "x", date: "2026-12-01", done: true }],
    streakDays: [{ date: "2026-12-01", complete: true }, { date: "2026-12-02", rest: true }],
  }, { start: "2026-11-30", end: "2026-12-06" }, "2026-12-07");
  assert.deepEqual(s, { days: 7, complete: 1, calories: 1500, foodDays: 2, liters: 1.98, tasksDone: 2, tasksTotal: 3, habitsDone: 1, spent: 17.5 });
});

const settings = { sleepMinutes: 480, prepMinutes: 60, freeDayBedtime: "23:30" };
const now = new Date(2026, 11, 19, 10, 0);
const base = { now, settings, morning: normalizeMorning({ on: true, time: "07:45" }) };

test("manhã: só mensagens futuras, à hora local certa", () => {
  const m = morningMessages(base);
  assert.equal(m.length, 9); // a de hoje já passou
  assert.equal(new Date(m[0].send_at).getTime(), new Date(2026, 11, 20, 7, 45).getTime());
  assert.equal(m[0].title, "Bom dia, domingo");
  assert.equal(m[0].body, "Dia livre. O que queres fazer hoje?");
});

test("manhã: junta aulas, tarefas, hábitos, dinheiro e chama", () => {
  const at = (h, title) => ({ start: new Date(2026, 11, 20, h, 30).toISOString(), end: new Date(2026, 11, 20, h + 1, 30).toISOString(), title, type: "aula", uid: title });
  const m = morningMessages({
    ...base, morning: normalizeMorning({ on: true, mode: "wake" }), events: [at(8, "Álgebra"), at(10, "Programação")],
    entries: [{ id: "1", kind: "task", title: "Dentista", date: "2026-12-20", startTime: "16:00", endTime: null, done: false }],
    habits: [{ id: "h", name: "Ler", days: 127, position: 0 }], perDay: 12.9, streak: 5,
  });
  assert.equal(m[0].body, "Álgebra às 08:30 e mais 1 aula, Dentista às 16:00, 1 hábito, 12 € para gastar, chama de 5 dias.".replace("12 €", "12\u00a0€"));
  assert.equal(new Date(m[0].send_at).getTime(), new Date(2026, 11, 20, 7, 30).getTime()); // 1 h para despachar
  assert.equal(m[1].body.includes("chama"), false);
  assert.equal(new Date(m[1].send_at).getTime(), new Date(2026, 11, 21, 7, 30).getTime()); // sem aulas: 23:30 + 8 h
});
