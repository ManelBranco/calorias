process.env.TZ = "Europe/Lisbon";
import test from "node:test";
import assert from "node:assert/strict";

const { computeSleepPlan } = await import("../js/agenda/sleep.js");

const S = { sleepMinutes: 480, prepMinutes: 60, freeDayBedtime: null };
const aula = (start, title = "Aula", type = "aula") => ({ uid: start + title, title, start, end: null, location: "", type });

test("verão: aula às 10:30 locais", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events: [aula("2026-10-19T09:30:00Z")], settings: S });
  assert.equal(p.status, "ok");
  assert.equal(p.targetDate, "2026-10-19");
  assert.equal(p.wake, "09:30");
  assert.equal(p.bedtime, "01:30");
  assert.equal(p.bedtimePassed, false);
  assert.equal(p.firstEvent.title, "Aula");
});

test("inverno: aula às 08:00 locais", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 25, 20, 0), events: [aula("2026-10-26T08:00:00Z")], settings: S });
  assert.equal(p.wake, "07:00");
  assert.equal(p.bedtime, "23:00");
});

test("00:30 conta como a noite anterior", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 27, 0, 30), events: [aula("2026-10-27T08:00:00Z")], settings: S });
  assert.equal(p.targetDate, "2026-10-27");
  assert.equal(p.bedtime, "23:00");
  assert.equal(p.bedtimePassed, true);
});

test("ignora por_inscrever e usa a aula seguinte", () => {
  const events = [aula("2026-10-19T06:00:00Z", "Opcional", "por_inscrever"), aula("2026-10-19T09:00:00Z", "Aula")];
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events, settings: S });
  assert.equal(p.firstEvent.title, "Aula");
  assert.equal(p.wake, "09:00");
});

test("escolhe o mais cedo independentemente da ordem", () => {
  const events = [aula("2026-10-19T12:00:00Z", "Tarde"), aula("2026-10-19T08:00:00Z", "Cedo", "exame")];
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events, settings: S });
  assert.equal(p.firstEvent.title, "Cedo");
});

test("ignora eventos de outros dias", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events: [aula("2026-10-20T08:00:00Z")], settings: { ...S, freeDayBedtime: "23:30" } });
  assert.equal(p.firstEvent, null);
});

test("sem aulas com hora de deitar 23:30", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events: [], settings: { ...S, freeDayBedtime: "23:30" } });
  assert.equal(p.status, "ok");
  assert.equal(p.firstEvent, null);
  assert.equal(p.bedtime, "23:30");
  assert.equal(p.wake, "07:30");
});

test("sem aulas com hora de deitar 00:30 (depois da meia-noite)", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events: [], settings: { ...S, freeDayBedtime: "00:30" } });
  assert.equal(p.bedtime, "00:30");
  assert.equal(p.wake, "08:30");
  assert.equal(p.bedtimePassed, false);
});

test("sem aulas e sem hora de deitar", () => {
  const p = computeSleepPlan({ now: new Date(2026, 9, 18, 20, 0), events: [], settings: S });
  assert.equal(p.status, "needs_free_day_bedtime");
  assert.equal(p.bedtime, null);
  assert.equal(p.wake, null);
  assert.equal(p.bedtimePassed, false);
});

test("mudança para a hora de verão: aula às 08:00 locais no dia a seguir", () => {
  // 28 mar 2027 às 01:00 UTC Lisboa passa para UTC+1; a 29 mar, 08:00 locais = 07:00Z.
  const p = computeSleepPlan({ now: new Date(2027, 2, 28, 20, 0), events: [aula("2027-03-29T07:00:00Z")], settings: S });
  assert.equal(p.targetDate, "2027-03-29");
  assert.equal(p.wake, "07:00");
  assert.equal(p.bedtime, "23:00");
  assert.equal(p.bedtimePassed, false);
});

test("noite da mudança de hora: aula a 28 mar às 08:00 locais (UTC+1)", () => {
  // A noite tem menos 1 h: acordar às 07:00 (UTC+1) menos 8 h reais = 22:00 de 27 mar (UTC+0).
  const p = computeSleepPlan({ now: new Date(2027, 2, 27, 20, 0), events: [aula("2027-03-28T07:00:00Z")], settings: S });
  assert.equal(p.targetDate, "2027-03-28");
  assert.equal(p.wake, "07:00");
  assert.equal(p.bedtime, "22:00");
});
