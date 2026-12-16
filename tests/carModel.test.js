process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FUELS, EXPENSE_CATEGORIES, normalizeCar, normalizeRefuel, normalizeExpense,
  carToRow, rowToCar, refuelToRow, rowToRefuel, expenseToRow, rowToExpense, pricePerLiter,
} from "../js/car/carModel.js";

test("normalizeCar", () => {
  const car = normalizeCar({ make: " Renault ", model: "Clio 1.2", fuel: "gasolina", year: 1997 });
  assert.equal(car.make, "Renault");
  assert.ok(car.id);
  assert.deepEqual(car.photoSettings, { focusX: 50, focusY: 50, blur: { on: false, x: 50, y: 80, size: 12 } });
  assert.equal(normalizeCar({ make: "A", model: "B", fuel: "diesel" }), null);
  assert.equal(normalizeCar({ make: " ", model: "B", fuel: "gpl" }), null);
  assert.equal(normalizeCar({ make: "A", model: "B", fuel: "gpl", year: 1800 }).year, null);
  assert.equal(normalizeCar({ make: "A", model: "B", fuel: "gpl", oilIntervalKm: 5 }).oilIntervalKm, null);
  assert.equal(normalizeCar({ make: "A", model: "B", fuel: "gpl", registrationDate: "2020-13-45" }).registrationDate, null);
  const ps = normalizeCar({ make: "A", model: "B", fuel: "gpl", photoSettings: { focusX: 500, blur: { on: true, size: 1, x: "a" } } }).photoSettings;
  assert.deepEqual(ps, { focusX: 100, focusY: 50, blur: { on: true, x: 50, y: 80, size: 4 } });
  assert.equal(FUELS.gasoleo, "Gasóleo");
  assert.equal(EXPENSE_CATEGORIES.inspecao, "Inspeção");
});

test("round-trip do carro", () => {
  const car = normalizeCar({
    make: "Renault", model: "Clio", fuel: "gasoleo", year: 2005, color: "Azul", plate: "AA-00-BB",
    registrationDate: "2005-05-10", lastInspectionDate: "2025-05-01", insuranceRenewalDate: "2027-03-03",
    oilIntervalKm: 10000, lastOilKm: 240000, initialKm: 245000, photoVersion: "v3", position: 2,
    photoSettings: { focusX: 30, focusY: 70, blur: { on: true, x: 20, y: 40, size: 10 } },
  });
  const row = carToRow(car, "u1");
  assert.equal(row.user_id, "u1");
  assert.equal(row.registration_date, "2005-05-10");
  assert.deepEqual(rowToCar(row), car);
});

test("refuel", () => {
  const r = rowToRefuel({
    id: "x", car_id: "c", refuel_date: "2026-11-01", refuel_time: "08:30:00", odometer: "1000",
    liters: "32.10", total: "55.85", full_tank: true, station: null,
  });
  assert.equal(r.time, "08:30");
  assert.equal(r.liters, 32.1);
  assert.equal(r.total, 55.85);
  const row = refuelToRow(r, "u1");
  assert.equal(row.refuel_time, "08:30");
  assert.deepEqual(rowToRefuel(row), r);
  const base = { carId: "c", date: "2026-11-01", odometer: 10, liters: 5, total: 8, fullTank: true };
  assert.ok(normalizeRefuel(base));
  assert.equal(normalizeRefuel({ ...base, liters: 0 }), null);
  assert.equal(normalizeRefuel({ ...base, total: 0 }), null);
  assert.equal(normalizeRefuel({ ...base, odometer: -1 }), null);
  assert.equal(normalizeRefuel({ ...base, date: "2026-02-31" }), null);
  assert.equal(normalizeRefuel({ ...base, liters: 201 }), null);
  assert.equal(normalizeRefuel({ ...base, time: "99:00" }).time, null);
});

test("expense", () => {
  const base = { carId: "c", date: "2026-11-01", category: "seguro", amount: 100 };
  const e = normalizeExpense(base);
  assert.equal(e.odometer, null);
  assert.deepEqual(rowToExpense(expenseToRow(e, "u1")), e);
  assert.equal(normalizeExpense({ ...base, category: "xpto" }), null);
  assert.equal(normalizeExpense({ ...base, amount: 0 }), null);
  assert.equal(rowToExpense({ id: "i", car_id: "c", expense_date: "2026-11-01", category: "iuc", amount: "12.50", odometer: null, notes: null }).amount, 12.5);
});

test("pricePerLiter", () => {
  assert.equal(pricePerLiter({ liters: 32, total: 56 }), 1.75);
});

test("arredondamento a 2 casas e mínimo 0,01", () => {
  const base = { carId: "c1", date: "2026-02-10", odometer: 1000, liters: 30, total: 50 };
  assert.equal(normalizeRefuel({ ...base, liters: 0.004 }), null);
  assert.equal(normalizeRefuel({ ...base, total: 12.345 }).total, 12.35);
  assert.equal(normalizeRefuel({ ...base, liters: 12.345 }).liters, 12.35);
  assert.equal(normalizeExpense({ carId: "c1", date: "2026-02-10", category: "outros", amount: 0.004 }), null);
  assert.equal(pricePerLiter(normalizeRefuel({ ...base, liters: 32, total: 56 })), 1.75);
});
