import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDemoState, normalizeDemo } from "../js/admin/demoData.js";
import { streakInfo, lastDays } from "../js/today/streakModel.js";
const calculateProfile = p => ({ dailyGoal: (10 * p.weight + 6.25 * p.height - 5 * p.age + 5) * 1.55 });
import { monthSummary } from "../js/money/moneyCalc.js";
import { normalizeTransaction } from "../js/money/moneyModel.js";

const today = "2026-12-21";

test("demo: a chama mostra os dias pedidos", () => {
  for (const flameDays of [0, 1, 100, 365]) {
    const s = buildDemoState({ flameDays }, today);
    assert.equal(streakInfo(s.streakDays, today).count, flameDays, `com hoje: ${flameDays}`);
    const off = buildDemoState({ flameDays, todayDone: false }, today);
    const info = streakInfo(off.streakDays, today);
    assert.equal(info.count, flameDays);
    assert.equal(info.litToday, false);
  }
  assert.equal(lastDays(buildDemoState({}, today).streakDays, today).every(d => d.status === "complete"), true);
});

test("demo: calorias, água, dinheiro, hábitos e tarefas como pedido", () => {
  const s = buildDemoState({ eatenCalories: 1650, goalCalories: 2400, glasses: 6, income: 850, spent: 312.4, habitsDone: 2, tasksDone: 1 }, today);
  assert.equal(s.items.filter(i => i.date === today).reduce((n, i) => n + i.calories, 0), 1650);
  assert.ok(Math.abs(calculateProfile(s.profile).dailyGoal - 2400) < 40);
  assert.equal(s.water.find(w => w.date === today).glasses, 6);
  const tx = s.money.transactions.map(normalizeTransaction);
  assert.equal(tx.includes(null), false);
  const m = monthSummary(tx, [], "2026-12");
  assert.equal(m.income, 850);
  assert.equal(Math.round(m.expense * 100) / 100, 312.4);
  assert.equal(s.habitChecks.filter(c => c.date === today).length, 2);
  assert.equal(s.agenda.entries.filter(e => e.done).length, 1);
  assert.equal(s.ownerId, null);
});

test("demo: valores fora do sítio ficam dentro dos limites", () => {
  const o = normalizeDemo({ flameDays: 5000, glasses: -3, habits: "a\n\n b ", habitsDone: 9, tasks: "" });
  assert.equal(o.flameDays, 999);
  assert.equal(o.glasses, 0);
  assert.deepEqual(o.habits, ["a", "b"]);
  assert.equal(o.habitsDone, 2);
  assert.deepEqual(o.tasks, []);
});

test("demo: o formulário guardado volta igual", () => {
  const o = normalizeDemo({ tasks: "a\nb\nc", tasksDone: 3 });
  assert.deepEqual(normalizeDemo(JSON.parse(JSON.stringify(o))), o);
});
