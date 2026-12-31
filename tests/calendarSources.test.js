process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import { listItemEvents, carEvents } from "../js/agenda/calendarSources.js";

const lists = [{ id: "l1", name: "Compras" }];

test("listItemEvents: com hora é evento à hora; sem hora é dia inteiro", () => {
  const items = [
    { id: "a", listId: "l1", text: "Pão", done: false, dueDate: "2026-12-20", dueTime: "10:00" },
    { id: "b", listId: "l1", text: "Leite", done: true, dueDate: "2026-12-21", dueTime: null },
  ];
  const [a, b] = listItemEvents(items, lists);
  assert.equal(a.start, "2026-12-20T10:00");
  assert.equal(a.title, "Compras: Pão");
  assert.equal(a.id, "li-a");
  assert.equal(a.editable, false);
  assert.deepEqual(a.extendedProps, { source: "listItem", itemId: "a" });
  assert.equal(b.allDay, true);
  assert.equal(b.start, "2026-12-21");
  assert.equal(b.title, "✓ Compras: Leite");
});

test("listItemEvents: sem data não há evento; texto fica só no title", () => {
  const items = [
    { id: "a", listId: "l1", text: "Sem data", done: false, dueDate: null, dueTime: null },
    { id: "b", listId: "l1", text: "<img src=x onerror=alert(1)>", done: false, dueDate: "2026-12-20", dueTime: null },
  ];
  const events = listItemEvents(items, lists);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, "Compras: <img src=x onerror=alert(1)>");
  assert.equal(JSON.stringify({ ...events[0], title: "" }).includes("<img"), false);
});

const car = { id: "c1", model: "Clio" };

test("carEvents: abastecimento sem hora é dia inteiro, com hora tem hora", () => {
  const refuels = [
    { id: "r1", carId: "c1", date: "2026-12-10", time: null, liters: 32.14, total: 55.85 },
    { id: "r2", carId: "c1", date: "2026-12-11", time: "08:30", liters: 40, total: 60 },
  ];
  const [r1, r2] = carEvents({ cars: [car], refuels, expenses: [] }, []);
  assert.equal(r1.allDay, true);
  assert.equal(r1.id, "rf-r1");
  assert.match(r1.title, /^Abastecimento 32,1 L · 55,85\s€$/);
  assert.deepEqual(r1.extendedProps, { source: "car", kind: "refuel", id: "r1" });
  assert.equal(r2.start, "2026-12-11T08:30");
  assert.equal(r2.editable, false);
});

test("carEvents: despesa e prazos", () => {
  const expenses = [{ id: "x1", carId: "c1", date: "2026-12-05", category: "seguro", amount: 120 }];
  const reminders = [
    { carId: "c1", kind: "inspecao", date: "2027-01-10" },
    { carId: "c1", kind: "iuc", date: "2027-01-31" },
    { carId: "c1", kind: "oleo", date: null },
  ];
  const events = carEvents({ cars: [car], refuels: [], expenses }, reminders);
  assert.equal(events.length, 3);
  const [ex, insp, iuc] = events;
  assert.match(ex.title, /^Seguro · 120,00\s€$/);
  assert.equal(ex.id, "ex-x1");
  assert.equal(ex.allDay, true);
  assert.equal(insp.title, "Inspeção (Clio)");
  assert.equal(insp.id, "rm-c1-inspecao");
  assert.equal(insp.allDay, true);
  assert.equal(insp.extendedProps.kind, "inspecao");
  assert.equal(iuc.title, "IUC até fim do mês (Clio)");
});

test("hábitos com hora: uma vez por dia marcado, sem os dias tirados", async () => {
  const { habitEvents } = await import("../js/agenda/calendarSources.js");
  const { normalizeHabit, normalizeCheck } = await import("../js/today/streakModel.js");
  const habits = [normalizeHabit({ id: "a", name: "Treinar", days: 62, startTime: "14:30", startDate: "2026-12-15" }), normalizeHabit({ id: "b", name: "Ler" })];
  const checks = [normalizeCheck({ habitId: "a", date: "2026-12-15" }), normalizeCheck({ habitId: "a", date: "2026-12-16", skipped: true })];
  const out = habitEvents(habits, checks, "2026-12-14", "2026-12-21");
  assert.deepEqual(out.map(e => [e.start, e.title]), [["2026-12-15T14:30", "✓ Treinar"], ["2026-12-17T14:30", "Treinar"], ["2026-12-18T14:30", "Treinar"]]);
});
