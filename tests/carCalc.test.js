process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  consumptionSegments, averageConsumption, fuelCostPerKm, currentKm, monthSpend,
  monthlySpendSeries, tripCost, nextInspection, nextIuc, nextInsurance, oilStatus, carReminders,
} from "../js/car/carCalc.js";

const r2 = (n) => Math.round(n * 100) / 100;
const refuels = () => [
  { odometer: 1500, liters: 12, total: 20, fullTank: true, date: "2026-11-10" },
  { odometer: 1000, liters: 30, total: 50, fullTank: true, date: "2026-11-01" },
  { odometer: 2000, liters: 31, total: 52.7, fullTank: true, date: "2026-11-20" },
  { odometer: 1400, liters: 20, total: 34, fullTank: false, date: "2026-11-08" },
];

test("consumptionSegments com abastecimentos baralhados e parciais", () => {
  const s = consumptionSegments(refuels());
  assert.equal(s.length, 2);
  assert.deepEqual([s[0].km, s[0].liters, r2(s[0].cost), r2(s[0].l100)], [500, 32, 54, 6.4]);
  assert.deepEqual([s[1].km, s[1].liters, r2(s[1].cost), r2(s[1].l100)], [500, 31, 52.7, 6.2]);
  assert.equal(r2(averageConsumption(refuels())), 6.3);
  assert.equal(Math.round(fuelCostPerKm(refuels()) * 1000) / 1000, 0.107);
});

test("casos limite do consumo", () => {
  const partialFirst = [
    { odometer: 900, liters: 10, total: 15, fullTank: false, date: "2026-10-01" },
    { odometer: 1000, liters: 30, total: 50, fullTank: true, date: "2026-11-01" },
    { odometer: 1500, liters: 30, total: 50, fullTank: true, date: "2026-11-10" },
  ];
  const s = consumptionSegments(partialFirst);
  assert.equal(s.length, 1);
  assert.equal(s[0].liters, 30);
  const same = [
    { odometer: 1000, liters: 30, total: 50, fullTank: true, date: "2026-11-01" },
    { odometer: 1000, liters: 30, total: 50, fullTank: true, date: "2026-11-02" },
  ];
  assert.equal(consumptionSegments(same).length, 0);
  assert.equal(averageConsumption(same), null);
  assert.equal(averageConsumption([same[0]]), null);
  assert.equal(averageConsumption([]), null);
  assert.equal(fuelCostPerKm([]), null);
});

test("currentKm", () => {
  assert.equal(currentKm({ initialKm: 900 }, refuels(), [{ odometer: 2100 }, { odometer: null }]), 2100);
  assert.equal(currentKm({ initialKm: 900 }, [], []), 900);
  assert.equal(currentKm({}, [], []), 0);
});

test("monthSpend e série mensal", () => {
  const rf = [
    { date: "2026-12-01", total: 50 },
    { date: "2026-11-30", total: 40 },
  ];
  const ex = [{ date: "2026-12-10", amount: 120 }];
  assert.deepEqual(monthSpend(rf, ex, "2026-12"), { fuel: 50, other: 120, total: 170 });
  const series = monthlySpendSeries(rf, ex, "2026-12", 3);
  assert.deepEqual(series.map((x) => x.ym), ["2026-10", "2026-11", "2026-12"]);
  assert.equal(series[1].fuel, 40);
  const long = monthlySpendSeries(rf, ex, "2026-02", 12);
  assert.equal(long[0].ym, "2025-03");
  assert.equal(long.length, 12);
});

test("tripCost", () => {
  const t = tripCost({ km: 300, l100: 6.4, pricePerLiter: 1.75, tolls: 10, people: 3 });
  assert.equal(r2(t.liters), 19.2);
  assert.equal(r2(t.fuelCost), 33.6);
  assert.equal(r2(t.total), 43.6);
  assert.equal(r2(t.perPerson), 14.53);
  assert.equal(tripCost({ km: 300, l100: 6.4, pricePerLiter: 1.75, people: 0 }), null);
  assert.equal(tripCost({ km: 0, l100: 6.4, pricePerLiter: 1.75 }), null);
});

test("nextInspection", () => {
  assert.deepEqual(nextInspection("1997-05-10", "2026-04-20", "2026-12-16"), { date: "2027-05-10", overdue: false });
  assert.deepEqual(nextInspection("1997-05-10", "2025-05-01", "2026-12-16"), { date: "2026-05-10", overdue: true });
  assert.deepEqual(nextInspection("2022-03-01", null, "2026-01-10"), { date: "2026-03-01", overdue: false });
  assert.deepEqual(nextInspection("2022-03-01", "2026-02-15", "2026-03-05"), { date: "2028-03-01", overdue: false });
  assert.deepEqual(nextInspection("2020-02-29", null, "2025-01-01"), { date: "2026-02-28", overdue: false });
  assert.deepEqual(nextInspection("2020-02-29", null, "2023-06-01"), { date: "2024-02-29", overdue: false });
  assert.equal(nextInspection(null, null, "2026-12-16"), null);
});

test("nextIuc", () => {
  assert.deepEqual(nextIuc("1997-05-10", [], "2026-12-16"), { month: "2027-05", dueBy: "2027-05-31" });
  assert.equal(nextIuc("1997-05-10", [], "2027-05-03").month, "2027-05");
  assert.equal(nextIuc("1997-05-10", [{ category: "iuc", date: "2027-05-02" }], "2027-05-03").month, "2028-05");
  assert.equal(nextIuc(null, [], "2026-12-16"), null);
});

test("nextInsurance", () => {
  assert.equal(nextInsurance("2025-03-03", "2026-12-16"), "2027-03-03");
  assert.equal(nextInsurance("2025-12-16", "2026-12-16"), "2026-12-16");
  assert.equal(nextInsurance(null, "2026-12-16"), null);
});

test("oilStatus", () => {
  assert.deepEqual(oilStatus({ oilIntervalKm: 10000, lastOilKm: 240000 }, 248310), { dueKm: 250000, remainingKm: 1690 });
  assert.equal(oilStatus({ lastOilKm: 240000 }, 248310), null);
});

test("carReminders põe em atraso primeiro", () => {
  const car = {
    registrationDate: "1997-05-10", lastInspectionDate: "2025-05-01",
    insuranceRenewalDate: "2027-03-03", oilIntervalKm: 10000, lastOilKm: 240000, initialKm: 248310,
  };
  const r = carReminders(car, [], [], "2026-12-16");
  assert.equal(r[0].kind, "inspecao");
  assert.equal(r[0].overdue, true);
  assert.equal(r[r.length - 1].kind, "oleo");
  assert.equal(r[r.length - 1].remainingKm, 1690);
  assert.deepEqual(r.map((x) => x.kind), ["inspecao", "seguro", "iuc", "oleo"]);
});
