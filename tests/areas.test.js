import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeAreas, guessArea, areaOf, itemsBetween, areaWeeks, stalledArea, AREA_IDS } from "../js/today/areasModel.js";
import { normalizeHabit, normalizeCheck } from "../js/today/streakModel.js";

const monday = "2026-12-14";
const today = "2026-12-17"; // quinta
const week = extra => itemsBetween({ start: monday, end: "2026-12-20", today, clock: "18:00", ...extra });
const entry = (id, title, date, more = {}) => ({ id, kind: "task", title, date, startTime: null, endTime: null, done: false, ...more });

test("áreas: ordem guardada, as que faltam no fim e nomes de origem a null", () => {
  const a = normalizeAreas([{ id: "body", name: "Corpo", paused: true, goals: [" Correr  5 km ", ""] }, { id: "family", name: "Casa" }, { id: "x" }, { id: "body" }]);
  assert.deepEqual(a.map(x => x.id), ["body", "family", ...AREA_IDS.filter(i => i !== "body" && i !== "family")]);
  assert.deepEqual(a[0], { id: "body", name: null, paused: true, goals: ["Correr 5 km"] });
  assert.equal(a[1].name, "Casa");
  assert.deepEqual(normalizeAreas(a), a);
  assert.ok(normalizeAreas(null).every(x => !x.paused && !x.goals.length));
});

test("áreas: adivinha pelo nome até a pessoa escolher", () => {
  assert.deepEqual(["Praxe", "Treinar peito", "Estudar AMAT", "Ligar à mãe", "Ler 10 minutos", "Pagar a luz", "Read a book", "Jantar em família"].map(guessArea),
    ["social", "body", "studies", "family", "reading", null, "reading", "family"]);
  assert.equal(areaOf(null, "Praxe"), "social");
  assert.equal(areaOf("body", "Praxe"), "body");
  assert.equal(areaOf("none", "Praxe"), null);
});

test("semana: eventos passam sozinhos, hábitos contam por dia e os tirados não aparecem", () => {
  const habits = [normalizeHabit({ id: "h", name: "Treinar", days: 62, startTime: "14:30", startDate: monday })];
  const checks = [normalizeCheck({ habitId: "h", date: monday }), normalizeCheck({ habitId: "h", date: "2026-12-15", skipped: true })];
  const items = week({ habits, checks, entries: [entry("e", "Praxe", today, { kind: "event", startTime: "16:00", endTime: "17:30" }), entry("f", "Praxe", today, { kind: "event", startTime: "21:00", endTime: "23:00" })] });
  assert.deepEqual(items.filter(i => i.source === "habit").map(i => [i.date, i.done]), [[monday, true], ["2026-12-16", false], [today, false], ["2026-12-18", false]]);
  assert.deepEqual(items.filter(i => i.event).map(i => i.done), [true, false]);
  const body = areaWeeks(normalizeAreas(null), items, monday, today).find(a => a.id === "body");
  assert.deepEqual(body.cells, ["done", "none", "missed", "planned", "planned", "none", "none"]);
  assert.deepEqual([body.done, body.total], [1, 4]);
});

test("área mais parada: a mais importante com coisas da agenda por fazer", () => {
  const areas = normalizeAreas(null);
  const stalled = (list, extra) => stalledArea(areaWeeks(list, week(extra), monday, today))?.id;
  const entries = [entry("a", "Ligar à mãe", monday), entry("b", "Estudar", "2026-12-15")];
  assert.equal(stalled(areas, { entries }), "studies");
  assert.equal(stalled(areas.map(a => ({ ...a, paused: a.id === "studies" })), { entries }), "family");
  assert.equal(stalled(areas, { entries: [entry("c", "Estudar", today)] }), undefined);
  // Um hábito sem hora falhado não chega; com hora, sim.
  assert.equal(stalled(areas, { habits: [normalizeHabit({ id: "h", name: "Ler", startDate: monday })] }), undefined);
  assert.equal(stalled(areas, { habits: [normalizeHabit({ id: "h", name: "Ler", startDate: monday, startTime: "21:00" })] }), "reading");
});

test("corridas: a marcada para hoje sai quando já foi feita", () => {
  const items = week({ runs: [{ id: "r", date: today, km: 2 }], planned: [{ date: today, kind: "easy" }, { date: "2026-12-19", kind: "walk" }] });
  assert.deepEqual(items.map(i => [i.title, i.done, i.area]), [["Corrida", true, "body"], ["Caminhada", false, "body"]]);
});

test("conta: área, hora, dia tirado e áreas vão e voltam iguais", async () => {
  const { habitToRow, rowToHabit, checkToRow, rowToCheck } = await import("../js/today/streakModel.js");
  const { settingsToRow, rowToSettings } = await import("../js/supabase/mappers.js");
  const habit = normalizeHabit({ id: "h", name: "Jantar", startTime: "14:30", endTime: "16:00", event: true, area: "family", startDate: monday });
  assert.deepEqual(rowToHabit({ ...habitToRow(habit, "u"), start_time: "14:30:00", end_time: "16:00:00" }), habit);
  const check = normalizeCheck({ habitId: "h", date: monday, skipped: true });
  assert.deepEqual(rowToCheck(checkToRow(check, "u")), check);
  const areas = normalizeAreas([{ id: "family", name: "Casa", paused: true, goals: ["Ligar"] }]);
  assert.deepEqual(normalizeAreas(rowToSettings(settingsToRow({ areas }, "u")).areas), areas);
});
