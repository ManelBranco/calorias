import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readXlsx } from "../js/agenda/xlsx.js";
import { findDates } from "../js/agenda/excelDates.js";

const TODAY = "2026-12-28";
const cells = rows => [{ name: "F", rows: rows.map(r => r.map(v => (v === null ? null : typeof v === "string" ? { text: v } : v))) }];
const brief = list => list.map(f => [f.date, f.startTime, f.endTime, f.title]);

test("excel: lê um ficheiro verdadeiro, com células unidas, datas e horas", async () => {
  const file = readFileSync(new URL("./fixtures/datas-exemplo.xlsx", import.meta.url));
  const sheets = await readXlsx(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const list = findDates(sheets, TODAY);
  assert.deepEqual(brief(list), [
    ["2027-01-12", "14:30", null, "Botanica & Jardins · 1.a Frequencia"],
    ["2027-01-15", "10:00", null, "Historia do Cha · 1.a Frequencia"],
    ["2027-01-20", "14:30", "16:00", "Astronomia Pratica · Teste"],
    ["2027-02-01", "09:00", null, "Botanica & Jardins · Exame"],
    ["2027-02-03", "09:30", null, "Historia do Cha · Exame"],
    ["2027-02-05", null, null, "Ceramica · Entrega"],
  ]);
  assert.equal(list[2].notes, "Sala: B12");
});

test("excel: um ficheiro que não é xlsx dá erro", async () => {
  await assert.rejects(readXlsx(new TextEncoder().encode("a;b;c\n1;2;3 texto comprido que chegue").buffer), /not_xlsx/);
  await assert.rejects(readXlsx(new ArrayBuffer(3)), /not_xlsx/);
});

test("excel: datas escritas de várias maneiras", () => {
  const when = text => findDates(cells([["Pintura", text]]), TODAY)[0]?.date;
  assert.equal(when("12/01/2027"), "2027-01-12");
  assert.equal(when("12-01-27"), "2027-01-12");
  assert.equal(when("2027-01-12"), "2027-01-12");
  assert.equal(when("12/01"), "2027-01-12");
  assert.equal(when("15/12"), "2026-12-15");
  assert.equal(when("terça, 12 de janeiro de 2027"), "2027-01-12");
  assert.equal(when("12 Mar 2027 às 9h"), "2027-03-12");
  assert.equal(when("31/02/2027"), undefined);
  assert.equal(when("2026/2027"), undefined);
  assert.equal(when("a definir"), undefined);
  assert.equal(when("3 marcadores"), undefined);
});

test("excel: a data primeiro, dia da semana e repetidas", () => {
  const list = findDates(cells([
    ["Mapa de exames 2026/2027", null, null, null],
    ["Data", "Dia", "Hora", "Disciplina"],
    ["12/01/2027", "Terça", "9h00-11h00", "Pintura"],
    ["12/01/2027", "Terça", "9h00-11h00", "Pintura"],
    ["a definir", null, null, "Escultura"],
    ["14/01/2027", "5ª feira", null, "Gravura"],
  ]), TODAY);
  assert.deepEqual(brief(list), [["2027-01-12", "09:00", "11:00", "Pintura"], ["2027-01-14", null, null, "Gravura"]]);
});

// Calendário inventado, com a mesma forma dos calendários de avaliação em grelha.
const DAYS = ["2ª feira", "3ª feira", "4ª feira", "5ª feira", "6ª feira", "Sábado"];
const week = (n, first) => [
  [n, ...DAYS.flatMap(d => [d, null])],
  [null, ...DAYS.flatMap((_, i) => [{ text: "x", date: `2027-01-${String(first + i).padStart(2, "0")}` }, null])],
];
const band = (label, cells, side = null, copy = false) => {
  const row = Array(14).fill(null);
  row[0] = copy ? { text: label, copy: "row" } : label;
  for (const [day, text] of Object.entries(cells)) row[1 + 2 * day] = text;
  row[13] = side;
  return row;
};

test("excel: grelha por semanas, com ano, época, siglas e legenda", () => {
  const list = findDates(cells([
    ["Período letivo: 4 de janeiro de 2027 a 30 de janeiro de 2027"],
    ...week("1", 4),
    band("1º ano", { 0: "Feriado", 1: "AM | 9:30 | P.E.2", 4: "9:30 AM P.E.2", 5: "BOT | 23:59 |Enunc TL3.1" }, "Avaliação Contínua/Periódica"),
    band("1º ano", { 0: "BOT | AulaP | TP2", 1: "Aula de campo", 4: "9:30 AM P.E." }, "Exame Normal", true),
    band("2º ano", { 0: { text: "CHA | T.P. | 9:00 (turno 1) CHA | T.P. | 10:45 (turno 2)", lines: ["CHA | T.P. | 9:00 (turno 1)", "CHA | T.P. | 10:45 (turno 2)"] } }, "Exame de Recurso"),
    ...week("2", 11),
    band("1º ano", { 2: "2ª aula BOT Trab.1", 3: "18:00 CHA P.E+T.P. 5" }),
    [null],
    [null, "P.E. - Prova escrita"], [null, "Ent. - Entrega de trabalho"],
  ]), TODAY);
  assert.deepEqual(list.map(f => [f.date, f.startTime, f.year, f.epoch, f.title]), [
    ["2027-01-04", null, "1.º ano", "normal", "BOT · Teste prático 2 (exame normal)"],
    ["2027-01-04", "09:00", "2.º ano", "recurso", "CHA · Teste prático (turno 1) (recurso)"],
    ["2027-01-04", "10:45", "2.º ano", "recurso", "CHA · Teste prático (turno 2) (recurso)"],
    ["2027-01-05", null, "1.º ano", "normal", "Aula de campo (exame normal)"],
    ["2027-01-05", "09:30", "1.º ano", "continua", "AM · Prova escrita 2"],
    ["2027-01-08", "09:30", "1.º ano", "continua", "AM · Prova escrita 2"],
    ["2027-01-08", "09:30", "1.º ano", "normal", "AM · Prova escrita (exame normal)"],
    ["2027-01-09", "23:59", "1.º ano", "continua", "BOT · Enunciado Trabalho laboratorial 3.1"],
    ["2027-01-13", null, "1.º ano", "continua", "BOT · Trabalho 1"],
    ["2027-01-14", "18:00", "1.º ano", "continua", "CHA · Prova escrita + Teste prático 5"],
  ]);
  assert.match(list[0].notes, /^Na aula prática\nNo ficheiro: BOT/);
});
