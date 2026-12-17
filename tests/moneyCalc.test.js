process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoExpenses, monthSummary, byCategory, paceSeries, lastMonths, goalProgress } from "../js/money/moneyCalc.js";

const items = [{ date: "2026-12-10", price: 3.2 }, { date: "2026-12-10", price: 2.3 }];
const refuels = [{ date: "2026-12-11", total: 50 }];
const src = { items, refuels, carExpenses: [] };
const autoList = autoExpenses({ ...src, auto: { diary: true, car: false } }, "2026-12");
const tx = [
  { id: "a", kind: "income", amount: 600, category: "salario", date: "2026-12-02", note: null },
  { id: "b", kind: "expense", amount: 30, category: "lazer", date: "2026-12-03", note: null },
];

test("autoExpenses agrupa por dia e fonte", () => {
  assert.deepEqual(autoList, [{ source: "diary", category: "alimentacao", amount: 5.5, date: "2026-12-10" }]);
  const both = autoExpenses({ ...src, carExpenses: [{ date: "2026-12-11", amount: 10 }, { date: "2026-11-30", amount: 9 }], auto: { diary: false, car: true } }, "2026-12");
  assert.deepEqual(both, [{ source: "car", category: "transportes", amount: 60, date: "2026-12-11" }]);
  assert.deepEqual(autoExpenses({ items: [{ date: "2026-12-10", price: 0 }], auto: { diary: true } }, "2026-12"), []);
});

test("monthSummary", () => {
  assert.deepEqual(monthSummary(tx, autoList, "2026-12"), { income: 600, expense: 35.5, balance: 564.5 });
  assert.deepEqual(monthSummary([], [], "2026-12"), { income: 0, expense: 0, balance: 0 });
});

test("byCategory", () => {
  const r = byCategory(tx, autoList, [{ category: "lazer", limit: 20 }, { category: "casa", limit: 50 }], "2026-12");
  assert.equal(r[0].category, "lazer");
  assert.equal(r[0].amount, 30); assert.equal(r[0].limit, 20); assert.equal(r[0].over, true);
  assert.equal(r[1].category, "alimentacao"); assert.equal(r[1].amount, 5.5); assert.equal(r[1].limit, null);
  assert.equal(r[2].category, "casa"); assert.equal(r[2].amount, 0); assert.equal(r[2].over, false);
  assert.equal(r.length, 3);
});

test("paceSeries", () => {
  const t = [];
  for (let d = 1; d <= 14; d++) t.push({ kind: "expense", amount: 10, category: "lazer", date: `2026-02-${String(d).padStart(2, "0")}` });
  const p = paceSeries(t, [], [{ category: "lazer", limit: 280 }], "2026-02", "2026-02-14");
  assert.equal(p.days.length, 28);
  assert.equal(p.cumulative.length, 14);
  assert.equal(p.ideal[13], 140);
  assert.equal(p.diff, 0);
  const q = paceSeries(t, [], [], "2026-02", "2026-02-14");
  assert.equal(q.ideal, null); assert.equal(q.diff, null);
  const e = paceSeries([], [], [], "2026-02", "2026-03-20");
  assert.equal(e.cumulative.length, 28);
  assert.ok(e.cumulative.every(v => v === 0));
});

test("lastMonths", () => {
  assert.deepEqual(lastMonths(tx, autoList, "2026-01", 3).map(m => m.ym), ["2025-11", "2025-12", "2026-01"]);
  const dec = lastMonths(tx, autoList, "2026-12", 1)[0];
  assert.deepEqual(dec, { ym: "2026-12", income: 600, expense: 35.5 });
});

test("goalProgress", () => {
  assert.deepEqual(goalProgress({ target: 500, saved: 620 }), { pct: 100, remaining: 0 });
  assert.deepEqual(goalProgress({ target: 500, saved: 125 }), { pct: 25, remaining: 375 });
  assert.deepEqual(goalProgress({ target: 0, saved: 0 }), { pct: 0, remaining: 0 });
});
