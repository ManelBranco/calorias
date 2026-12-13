process.env.TZ = "Europe/Lisbon";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  assert.deepEqual(parseIcs(param), []);
  const ex = "BEGIN:VEVENT\nUID:z\nDTSTART;VALUE=DATE-TIME:20261019T093000Z\nSUMMARY:Exame - B - C\nDESCRIPTION:Tipo de evento: Exame\nEND:VEVENT\n";
  const r = parseIcs(ex);
  assert.equal(r[0].type, "exame");
  assert.equal(r[0].end, null);
});
