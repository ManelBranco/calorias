import { test } from "node:test";
import assert from "node:assert/strict";
import { dayPlan, progress, nextUp, activityByDay, streak, yearRows } from "../js/today/todayModel.js";
import { addDays } from "../js/utils.js";

const now = new Date(2026, 11, 19, 15, 0);
const today = "2026-12-19";
const at = (h, m = 0) => new Date(2026, 11, 19, h, m).toISOString();
const daysFrom = offsets => new Map(offsets.map(o => [addDays(today, -o), new Set(["comida"])]));

test("plano do dia: ordem, aulas feitas sozinhas e só hoje", () => {
  const plan = dayPlan({
    now,
    events: [
      { title: "FAPL", start: at(8, 30), end: at(10), type: "aula" },
      { title: "AMAT", start: at(14), end: at(16), type: "aula" },
      { title: "Outro dia", start: new Date(2026, 11, 20, 9).toISOString() },
    ],
    entries: [
      { id: "a", kind: "task", title: "Correr", date: today, startTime: "18:00", endTime: null, done: false },
      { id: "b", kind: "task", title: "Ler", date: today, startTime: null, endTime: null, done: true },
      { id: "c", kind: "task", title: "Ontem", date: "2026-12-18", startTime: null, endTime: null, done: false },
    ],
    listItems: [{ id: "i", listId: "l", text: "Leite", done: false, dueDate: today, dueTime: null }],
    lists: [{ id: "l", name: "Compras" }],
  });
  assert.deepEqual(plan.map(i => i.title), ["FAPL", "AMAT", "Correr", "Leite", "Ler"]);
  assert.deepEqual(plan.map(i => i.done), [true, false, false, false, true]);
  assert.deepEqual(progress(plan), { done: 2, total: 5, share: 0.4 });
  assert.deepEqual([nextUp(plan, now).item.title, nextUp(plan, now).state], ["AMAT", "now"]);
  const later = new Date(2026, 11, 19, 17);
  assert.equal(nextUp(plan.filter(i => i.title !== "AMAT"), later).item.title, "Correr");
});

test("dia vazio", () => {
  assert.deepEqual(progress(dayPlan({ now })), { done: 0, total: 0, share: 0 });
  assert.equal(nextUp([], now), null);
});

test("sequência: seguidos, hoje por registar e folga", () => {
  assert.equal(streak(new Map(), today).count, 0);
  assert.equal(streak(daysFrom([0, 1, 2]), today).count, 3);
  assert.equal(streak(daysFrom([1, 2, 3]), today).count, 3);
  assert.equal(streak(daysFrom([0, 1, 3, 4]), today).count, 4);
});

test("sequência: duas falhas seguidas ou na mesma semana quebram", () => {
  assert.equal(streak(daysFrom([0, 1, 4, 5]), today).count, 2);
  assert.equal(streak(daysFrom([0, 2, 4, 5]), today).count, 2);
  assert.equal(streak(daysFrom([0, 2, 3, 4, 5, 6, 7, 9]), today).count, 8);
  assert.equal(streak(daysFrom([3, 4, 5]), today).count, 0);
  assert.equal(streak(daysFrom([2, 3, 4]), today).count, 3);
});

test("atividade: conta tipos diferentes e ignora o futuro", () => {
  const days = activityByDay({
    items: [{ date: today }, { date: today }],
    transactions: [{ date: today }, { date: "2026-12-25" }],
    entries: [{ date: today, done: false }],
  }, today);
  assert.deepEqual([...days.get(today)], ["comida", "dinheiro"]);
  assert.equal(days.has("2026-12-25"), false);
});

test("ano em dias", () => {
  const rows = yearRows(daysFrom([0]), today);
  assert.equal(rows.length, 12);
  assert.equal(rows.flat().length, 365);
  assert.equal(rows[11][18].level, 1);
  assert.equal(rows[11][19].level, null);
  assert.equal(rows[0][0].level, 0);
  assert.equal(yearRows(new Map(), "2028-03-01")[1].length, 29);
});
