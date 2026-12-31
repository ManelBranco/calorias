process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import { profileToRow, rowToProfile } from "../js/supabase/mappers.js";

test("profileToRow usa macro_plan e ignora campos locais", () => {
  const row = profileToRow(
    { gender: "female", age: 25, weight: 60.5, height: 165, activity: "light", goal: "cutting", macroPlan: "lower", theme: "dark" },
    "u1"
  );
  assert.deepEqual(row, {
    id: "u1", gender: "female", age: 25, weight: 60.5, height: 165,
    activity: "light", goal: "cutting", macro_plan: "lower",
  });
});

test("rowToProfile converte macro_plan e números", () => {
  const profile = rowToProfile({
    id: "u1", gender: "male", age: "30", weight: "78", height: "178",
    activity: "moderate", goal: "maintain", macro_plan: "higher", theme: "dark", updated_at: "2026-01-01",
  });
  assert.equal(profile.macroPlan, "higher");
  assert.equal("macro_plan" in profile, false);
  assert.equal(profile.age, 30);
  assert.equal(profile.weight, 78);
});

const {
  entryToRow, rowToEntry, listToRow, rowToList,
  listItemToRow, rowToListItem, settingsToRow, rowToSettings,
} = await import("../js/supabase/mappers.js");

test("entryToRow/rowToEntry: ida e volta e nomes das colunas", () => {
  const entry = { id: "e1", kind: "event", title: "Teste", date: "2026-12-14", startTime: "14:00", endTime: "15:30", done: false, notes: "sala 2", area: "body" };
  const row = entryToRow(entry, "u1");
  assert.deepEqual(row, {
    id: "e1", user_id: "u1", kind: "event", title: "Teste", entry_date: "2026-12-14",
    start_time: "14:00", end_time: "15:30", done: false, notes: "sala 2", area: "body",
  });
  assert.deepEqual(rowToEntry(row), entry);
});

test("rowToEntry corta os segundos do time do Postgres e mantém null", () => {
  const entry = rowToEntry({
    id: "e2", user_id: "u1", kind: "task", title: "Pão", entry_date: "2026-12-14",
    start_time: "14:00:00", end_time: null, done: true, notes: null, updated_at: "2026-12-13T10:00:00Z",
  });
  assert.equal(entry.startTime, "14:00");
  assert.equal(entry.endTime, null);
  assert.equal(entry.notes, "");
  assert.equal("user_id" in entry, false);
});

test("listToRow/rowToList: ida e volta", () => {
  const list = { id: "l1", name: "Compras", slug: "compras", position: 0 };
  const row = listToRow(list, "u1");
  assert.deepEqual(row, { id: "l1", user_id: "u1", name: "Compras", slug: "compras", position: 0 });
  assert.deepEqual(rowToList(row), list);
  assert.equal(rowToList({ ...row, slug: null }).slug, null);
});

test("listItemToRow/rowToListItem: ida e volta com list_id", () => {
  const item = { id: "i1", listId: "l1", text: "Leite", done: false, position: 2 };
  const row = listItemToRow(item, "u1");
  assert.deepEqual(row, {
    id: "i1", user_id: "u1", list_id: "l1", text: "Leite", done: false, position: 2,
    due_date: null, due_time: null,
  });
  assert.deepEqual(rowToListItem(row), { ...item, dueDate: null, dueTime: null });
});

test("list item com dia e hora: due_date/due_time ida e volta (segundos cortados)", () => {
  const item = { id: "i2", listId: "l1", text: "Pão", done: false, position: 0, dueDate: "2026-12-20", dueTime: "10:00" };
  const row = listItemToRow(item, "u1");
  assert.equal(row.due_date, "2026-12-20");
  assert.equal(row.due_time, "10:00");
  const back = rowToListItem({ ...row, due_time: "10:00:00" });
  assert.equal(back.dueDate, "2026-12-20");
  assert.equal(back.dueTime, "10:00");
  assert.equal(listItemToRow({ ...item, dueDate: null, dueTime: "10:00" }, "u1").due_time, null);
});

test("settingsToRow não leva hasTimetable; rowToSettings corta segundos", () => {
  const settings = { sleepMinutes: 450, prepMinutes: 45, freeDayBedtime: "23:30", defaultListsCreated: true, hasTimetable: true };
  const row = settingsToRow(settings, "u1");
  assert.deepEqual(row, {
    user_id: "u1", sleep_minutes: 450, prep_minutes: 45, free_day_bedtime: "23:30", default_lists_created: true,
    money_auto_diary: true, money_auto_car: true,
    water_goal: 8, glass_ml: 250, streak_water: true, streak_food: true, streak_run: true, step_goal: null, streak_steps: false, gym_days: "nnnnnnn", areas: null,
  });
  assert.equal("hasTimetable" in row, false);
  assert.equal("has_timetable" in row, false);
  const back = rowToSettings({ ...row, free_day_bedtime: "23:30:00", updated_at: "x" });
  assert.equal(back.freeDayBedtime, "23:30");
  assert.deepEqual(back, { sleepMinutes: 450, prepMinutes: 45, freeDayBedtime: "23:30", defaultListsCreated: true, moneyAutoDiary: true, moneyAutoCar: true, waterGoal: 8, glassMl: 250, streakWater: true, streakFood: true, streakRun: true, stepGoal: null, streakSteps: false, gymDays: "nnnnnnn", areas: null });
  assert.equal(rowToSettings({ ...row, free_day_bedtime: null }).freeDayBedtime, null);
});

test("settings: sem as colunas money_auto_* o valor é true; false é respeitado", () => {
  const bare = { sleep_minutes: 480, prep_minutes: 60, free_day_bedtime: null, default_lists_created: false };
  const s = rowToSettings(bare);
  assert.equal(s.moneyAutoDiary, true);
  assert.equal(s.moneyAutoCar, true);
  const off = rowToSettings({ ...bare, money_auto_diary: false, money_auto_car: false });
  assert.equal(off.moneyAutoDiary, false);
  assert.equal(off.moneyAutoCar, false);
  const row = settingsToRow({ sleepMinutes: 480, prepMinutes: 60, moneyAutoDiary: false }, "u1");
  assert.equal(row.money_auto_diary, false);
  assert.equal(row.money_auto_car, true);
});
