import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLine } from "../js/today/quickCapture.js";
import { spokenToText } from "../js/today/voice.js";

// Sábado, 19 de dezembro de 2026, 15:00
const now = new Date(2026, 11, 19, 15, 0);
const en = line => parseLine(line, now, "en");
const es = line => parseLine(line, now, "es");

test("inglês: dia, hora e data", () => {
  assert.deepEqual(en("dentist tuesday 4pm"), { kind: "entry", title: "Dentist", date: "2026-12-22", startTime: "16:00" });
  assert.deepEqual(en("Meeting on Monday at 9:30am"), { kind: "entry", title: "Meeting", date: "2026-12-21", startTime: "09:30" });
  assert.deepEqual(en("call grandma tomorrow"), { kind: "entry", title: "Call grandma", date: "2026-12-20", startTime: null });
  assert.equal(en("exam the day after tomorrow").date, "2026-12-21");
  assert.equal(en("Rita's birthday 14 March").date, "2027-03-14");
  assert.equal(en("Rita's birthday March 14").date, "2027-03-14");
  assert.equal(en("gym at 6pm").startTime, "18:00");
  assert.equal(en("lunch with Ana at noon").startTime, "12:00");
});

test("inglês: compras, dinheiro e o resto", () => {
  assert.deepEqual(en("buy milk"), { kind: "list", slug: "compras", text: "Milk", dueDate: null, dueTime: null });
  assert.deepEqual(en("lunch €7.50"), { kind: "expense", amount: 7.5, category: "alimentacao", note: "Lunch", date: "2026-12-19" });
  assert.equal(en("spent 20€ on petrol").category, "transportes");
  assert.equal(en("got paid 500€ salary").kind, "income");
  assert.equal(en("got paid 500€ salary").category, "salario");
  assert.equal(en("pay rent 300€ tomorrow").kind, "entry");
  assert.deepEqual(en("renew passport"), { kind: "list", slug: "nao_esquecer", text: "Renew passport", dueDate: null, dueTime: null });
});

test("espanhol: dia, hora e data", () => {
  assert.deepEqual(es("dentista martes 16h"), { kind: "entry", title: "Dentista", date: "2026-12-22", startTime: "16:00" });
  assert.deepEqual(es("reunión el lunes a las 9:30"), { kind: "entry", title: "Reunión", date: "2026-12-21", startTime: "09:30" });
  assert.equal(es("llamar a la abuela mañana").date, "2026-12-20");
  assert.equal(es("llamar a la abuela mañana").title, "Llamar a la abuela");
  assert.equal(es("examen pasado mañana").date, "2026-12-21");
  assert.equal(es("cumple de Rita 14 de marzo").date, "2027-03-14");
  assert.equal(es("cena a las 9 de la noche").startTime, "21:00");
  assert.equal(es("correr mañana por la mañana").date, "2026-12-20");
});

test("espanhol: compras e dinheiro", () => {
  assert.deepEqual(es("comprar leche"), { kind: "list", slug: "compras", text: "Leche", dueDate: null, dueTime: null });
  assert.equal(es("gasté 12€ en el supermercado").category, "alimentacao");
  assert.equal(es("gasté 12€ en el supermercado").kind, "expense");
  assert.equal(es("cobré 600€ de sueldo").kind, "income");
});

test("voz noutras línguas: separa e limpa", () => {
  assert.equal(spokenToText("dentist Tuesday at 4 p.m. and then buy milk", "en"), "Dentist Tuesday at 4 pm\nBuy milk");
  assert.equal(spokenToText("dentista el martes a las 4 de la tarde y luego comprar leche", "es"), "Dentista el martes a las 4 de la tarde\nComprar leche");
});
