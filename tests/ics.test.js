process.env.TZ = "Europe/Lisbon";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseIcs } from "../supabase/functions/horario/ics.js";

const fixture = readFileSync(new URL("./fixtures/horario-exemplo.ics", import.meta.url), "utf8");

test("parseIcs lê os 5 eventos da fixture", () => {
  assert.equal(parseIcs(fixture).length, 5);
});

test("aula: UTC, título, tipo e local", () => {
  const e = parseIcs(fixture).find(x => x.uid === "evt-0001@exemplo");
  assert.equal(e.start, "2026-10-19T09:30:00.000Z");
  assert.equal(e.end, "2026-10-19T11:30:00.000Z");
  assert.equal(e.title, "AMAT (TP2)");
  assert.equal(e.type, "aula");
  assert.equal(e.location, "A (A.S2.14)");
});

test("aula depois da mudança de hora mantém UTC", () => {
  const e = parseIcs(fixture).find(x => x.uid === "evt-0002@exemplo");
  assert.equal(e.start, "2026-10-26T08:00:00.000Z");
  assert.equal(e.title, "PROG 1 (PL3)");
});

test("avaliação: tipo e local desescapado", () => {
  const e = parseIcs(fixture).find(x => x.uid === "evt-0003@exemplo");
  assert.equal(e.type, "avaliacao");
  assert.equal(e.title, "SCMP (Prova Escrita 1)");
  assert.ok(e.location.includes(", "));
  assert.ok(!e.location.includes("\\"));
});

test("avaliação por inscrever", () => {
  const e = parseIcs(fixture).find(x => x.uid === "evt-0004@exemplo");
  assert.equal(e.type, "por_inscrever");
  assert.equal(e.title, "ALGL (EE)");
});

test("linha dobrada com CRLF dá o título completo", () => {
  const e = parseIcs(fixture).find(x => x.uid === "evt-0005@exemplo");
  assert.equal(e.title, "BDAD (T1)");
  assert.equal(e.type, "aula");
});

test("resultado ordenado por start", () => {
  const s = parseIcs(fixture).map(e => e.start);
  assert.deepEqual(s, [...s].sort());
});

test("vazio, sem DTSTART, parâmetros e exame", () => {
  assert.deepEqual(parseIcs(""), []);
  const sem = "BEGIN:VEVENT\nUID:x\nSUMMARY:Aula - A\nEND:VEVENT\n";
  assert.deepEqual(parseIcs(sem), []);
  const param = "BEGIN:VEVENT\nUID:y\nDTSTART;TZID=Europe/Lisbon:20261019T093000\nSUMMARY:Aula - A\nEND:VEVENT\n";
  assert.equal(parseIcs(param)[0].start, "2026-10-19T08:30:00.000Z");
  const ex = "BEGIN:VEVENT\nUID:z\nDTSTART;VALUE=DATE-TIME:20261019T093000Z\nSUMMARY:Exame - B - C\nDESCRIPTION:Tipo de evento: Exame\nEND:VEVENT\n";
  const r = parseIcs(ex);
  assert.equal(r[0].type, "exame");
  assert.equal(r[0].end, null);
});

// ---- calendários genéricos (Google, etc.) ----
const google = readFileSync(new URL("./fixtures/google-exemplo.ics", import.meta.url), "utf8");
const NOW = new Date("2026-01-10T12:00:00Z");
const run = () => parseIcs(google, { now: NOW });
const mat = () => run().filter(e => e.uid.startsWith("mat@x"));

test("Matemática: repetição, EXDATE e RECURRENCE-ID", () => {
  const s = mat().map(e => e.start);
  assert.deepEqual(s, ["2026-01-05T09:00:00.000Z", "2026-01-19T14:00:00.000Z", "2026-01-26T09:00:00.000Z"]);
  assert.equal(mat()[1].title, "Matemática (sala nova)");
  assert.equal(mat()[0].end, "2026-01-05T10:30:00.000Z");
  assert.equal(mat()[2].end, "2026-01-26T10:30:00.000Z");
});

test("Feriado de dia inteiro", () => {
  const e = run().find(x => x.title === "Feriado");
  assert.equal(e.allDay, true);
  assert.equal(e.start, "2026-01-20");
  assert.equal(e.end, "2026-01-21");
});

test("Cancelado não aparece; Reunião no verão é UTC+1", () => {
  assert.ok(!run().some(e => e.title === "Cancelado"));
  assert.equal(run().find(e => e.title === "Reunião").start, "2026-07-01T09:00:00.000Z");
});

test("Ginásio: hora flutuante, BYDAY e UNTIL", () => {
  const g = run().filter(e => e.title === "Ginásio").map(e => e.start);
  assert.deepEqual(g, [6, 8, 13, 15].map(d => `2026-01-${String(d).padStart(2, "0")}T18:00:00.000Z`));
});

test("allDay é sempre booleano e a fixture IPLeiria mantém 5 eventos", () => {
  assert.ok(run().every(e => typeof e.allDay === "boolean"));
  assert.equal(parseIcs(fixture).length, 5);
  assert.ok(parseIcs(fixture).every(e => e.allDay === false));
});

test("RRULE diário sem fim fica dentro da janela e do limite", () => {
  const t = "BEGIN:VEVENT\nUID:d\nSUMMARY:D\nDTSTART:20250101T080000Z\nRRULE:FREQ=DAILY\nEND:VEVENT\n";
  const r = parseIcs(t, { now: NOW });
  assert.ok(r.length >= 420 && r.length <= 430, String(r.length));
  assert.ok(r.length <= 5000);
});

test("RRULE sem avanço possível termina pelo limite de passos", () => {
  const t = "BEGIN:VEVENT\nUID:d\nSUMMARY:D\nDTSTART:00010131T080000Z\nRRULE:FREQ=MONTHLY;COUNT=999999999\nEND:VEVENT\n";
  assert.deepEqual(parseIcs(t, { now: NOW }), []);
});

test("EXDATE com vários valores, TZID desconhecido e mensal no dia 31", () => {
  const t = [
    "BEGIN:VEVENT", "UID:a", "SUMMARY:A", "DTSTART;TZID=Nao/Existe:20260105T090000",
    "RRULE:FREQ=DAILY;COUNT=4", "EXDATE;TZID=Nao/Existe:20260106T090000,20260107T090000", "END:VEVENT",
    "BEGIN:VEVENT", "UID:m", "SUMMARY:M", "DTSTART:20260131T100000Z", "RRULE:FREQ=MONTHLY;COUNT=3", "END:VEVENT",
  ].join("\n");
  const r = parseIcs(t, { now: NOW });
  assert.deepEqual(r.filter(e => e.uid.startsWith("a")).map(e => e.start), ["2026-01-05T09:00:00.000Z", "2026-01-08T09:00:00.000Z"]);
  assert.deepEqual(r.filter(e => e.uid.startsWith("m")).map(e => e.start), ["2026-01-31T10:00:00.000Z", "2026-03-31T10:00:00.000Z", "2026-05-31T10:00:00.000Z"]);
});

test("resultado não depende do TZ da máquina", () => {
  const code = `import { parseIcs } from ${JSON.stringify(new URL("../supabase/functions/horario/ics.js", import.meta.url).href)};
import { readFileSync } from "node:fs";
const t = readFileSync(new URL(${JSON.stringify(new URL("./fixtures/google-exemplo.ics", import.meta.url).href)}), "utf8");
console.log(JSON.stringify(parseIcs(t, { now: new Date("2026-01-10T12:00:00Z") })));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ: "Asia/Tokyo" } }).toString();
  assert.deepEqual(JSON.parse(out), JSON.parse(JSON.stringify(run())));
});

// ---- resistência a calendários abusivos e casos extra ----
const ev = (lines) => ["BEGIN:VEVENT", "UID:u", "SUMMARY:S", ...lines, "END:VEVENT"].join("\n");
const starts = (r) => r.map(e => e.start);

test("mudança de hora em Lisboa: 09:00 locais mantêm-se", () => {
  const mar = ev(["DTSTART;TZID=Europe/Lisbon:20260316T090000", "RRULE:FREQ=WEEKLY;COUNT=4"]);
  assert.deepEqual(starts(parseIcs(mar, { now: new Date("2026-03-20T12:00:00Z") })),
    ["2026-03-16T09:00:00.000Z", "2026-03-23T09:00:00.000Z", "2026-03-30T08:00:00.000Z", "2026-04-06T08:00:00.000Z"]);
  const out = ev(["DTSTART;TZID=Europe/Lisbon:20261012T090000", "RRULE:FREQ=WEEKLY;COUNT=4"]);
  assert.deepEqual(starts(parseIcs(out, { now: new Date("2026-10-15T12:00:00Z") })),
    ["2026-10-12T08:00:00.000Z", "2026-10-19T08:00:00.000Z", "2026-10-26T09:00:00.000Z", "2026-11-02T09:00:00.000Z"]);
});

test("INTERVAL gigante não lança e é limitado", () => {
  const t = ev(["DTSTART;TZID=Europe/Lisbon:20260105T090000", "RRULE:FREQ=DAILY;INTERVAL=1000000000"]);
  const r = parseIcs(t, { now: NOW });
  assert.deepEqual(starts(r), ["2026-01-05T09:00:00.000Z"]);
  const y = ev(["DTSTART;TZID=Europe/Lisbon:20260105T090000", "RRULE:FREQ=YEARLY;INTERVAL=999999999999"]);
  assert.ok(Array.isArray(parseIcs(y, { now: NOW })));
});

test("EXDATE em UTC e em VALUE=DATE", () => {
  const a = ev(["DTSTART;TZID=Europe/Lisbon:20260105T090000", "RRULE:FREQ=DAILY;COUNT=3", "EXDATE:20260106T090000Z"]);
  assert.deepEqual(starts(parseIcs(a, { now: NOW })), ["2026-01-05T09:00:00.000Z", "2026-01-07T09:00:00.000Z"]);
  const b = ev(["DTSTART;VALUE=DATE:20260105", "RRULE:FREQ=DAILY;COUNT=3", "EXDATE;VALUE=DATE:20260107"]);
  assert.deepEqual(starts(parseIcs(b, { now: NOW })), ["2026-01-05", "2026-01-06"]);
});

test("BYDAY: repetidos e ordinais são ignorados; UNTIL só com data inclui o dia", () => {
  const a = ev(["DTSTART:20260106T180000", "RRULE:FREQ=WEEKLY;BYDAY=1MO,TU,TU;COUNT=3"]);
  assert.deepEqual(starts(parseIcs(a, { now: NOW })), ["2026-01-06T18:00:00.000Z", "2026-01-13T18:00:00.000Z", "2026-01-20T18:00:00.000Z"]);
  const b = ev(["DTSTART:20260106T180000", "RRULE:FREQ=DAILY;UNTIL=20260108"]);
  assert.equal(parseIcs(b, { now: NOW }).length, 3);
});

test("COUNT conta as ocorrências saltadas antes da janela", () => {
  const t = ev(["DTSTART:20250101T080000Z", "RRULE:FREQ=DAILY;COUNT=400"]);
  const r = parseIcs(t, { now: NOW });
  assert.equal(r.length, 85);
  assert.equal(r[0].start, "2025-11-12T08:00:00.000Z");
  assert.equal(r.at(-1).start, "2026-02-04T08:00:00.000Z");
  const gone = ev(["DTSTART:20200101T080000Z", "RRULE:FREQ=DAILY;COUNT=400"]);
  assert.deepEqual(parseIcs(gone, { now: NOW }), []);
});

test("calendários abusivos terminam depressa e sem lançar", () => {
  const time = (text) => { const t0 = performance.now(); const r = parseIcs(text, { now: NOW }); return [r, performance.now() - t0]; };
  const many = Array.from({ length: 2000 }, (_, i) =>
    ev([`DTSTART;TZID=Europe/Lisbon:20260105T09${String(i % 60).padStart(2, "0")}00`, "RRULE:FREQ=WEEKLY"])).join("\n");
  let [r, ms] = time(many);
  assert.ok(ms < 1500, `2000 semanais: ${ms}ms`);
  assert.ok(r.length <= 5000);
  const old = Array.from({ length: 300 }, (_, i) =>
    ev([`DTSTART;TZID=Europe/Lisbon:19700101T0${i % 10}0000`, "RRULE:FREQ=DAILY;UNTIL=20240101T000000Z"])).join("\n");
  [r, ms] = time(old);
  assert.ok(ms < 1500, `300 desde 1970: ${ms}ms`);
  assert.deepEqual(r, []);
  [r, ms] = time(ev(["DTSTART;TZID=Europe/Lisbon:20260105T090000", "RRULE:FREQ=DAILY;INTERVAL=1000000000"]));
  assert.ok(ms < 1500);
});
