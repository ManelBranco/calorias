import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLine, parseCapture } from "../js/today/quickCapture.js";

// Sábado, 19 de dezembro de 2026, 15:00
const now = new Date(2026, 11, 19, 15, 0);
const p = line => parseLine(line, now);

test("dia da semana e hora vão para a agenda", () => {
  assert.deepEqual(p("dentista ter 16h"), { kind: "entry", title: "Dentista", date: "2026-12-22", startTime: "16:00" });
  assert.deepEqual(p("Reunião na segunda-feira às 9h30"), { kind: "entry", title: "Reunião", date: "2026-12-21", startTime: "09:30" });
  assert.deepEqual(p("jantar sábado às 20"), { kind: "entry", title: "Jantar", date: "2026-12-19", startTime: "20:00" });
  assert.equal(p("jantar sábado às 12:00").date, "2026-12-26");
});

test("datas relativas e escritas", () => {
  assert.deepEqual(p("ligar à avó amanhã"), { kind: "entry", title: "Ligar à avó", date: "2026-12-20", startTime: null });
  assert.equal(p("exame depois de amanhã").date, "2026-12-21");
  assert.equal(p("entregar trabalho dia 22").date, "2026-12-22");
  assert.equal(p("entregar trabalho dia 5").date, "2027-01-05");
  assert.equal(p("consulta 3/1").date, "2027-01-03");
  assert.equal(p("anos da Rita 14 de março").date, "2027-03-14");
  assert.equal(p("viagem 31/2").kind, "list");
});

test("só hora: hoje se ainda vem, amanhã se já passou", () => {
  assert.equal(p("treino às 18h").date, "2026-12-19");
  assert.equal(p("treino às 8h").date, "2026-12-20");
});

test("palavras que parecem datas ou horas não enganam", () => {
  for (const line of ["ter paciência", "pedir segunda via do cartão", "estudar 2h", "1/2 kg de arroz", "ver quarta parte"]) {
    assert.equal(p(line).kind, "list", line);
  }
});

test("compras vão para a lista Compras, com dia se houver", () => {
  assert.deepEqual(p("comprar leite"), { kind: "list", slug: "compras", text: "Leite", dueDate: null, dueTime: null });
  assert.equal(p("comprar pão amanhã").dueDate, "2026-12-20");
  assert.equal(p("comprar prenda 20€").kind, "list");
});

test("dinheiro: valor em euros, categoria e data", () => {
  assert.deepEqual(p("almoço 7,50€"), { kind: "expense", amount: 7.5, category: "alimentacao", note: "Almoço", date: "2026-12-19" });
  assert.deepEqual(p("gastei 12 euros em cinema ontem"), { kind: "expense", amount: 12, category: "lazer", note: "Cinema", date: "2026-12-18" });
  assert.deepEqual(p("recebi 1.200,50 € de salário"), { kind: "income", amount: 1200.5, category: "salario", note: "Salário", date: "2026-12-19" });
  assert.equal(p("coisa 5€").category, "outros");
  assert.equal(p("0€ nada").kind, "list");
});

test("pagamentos por fazer são tarefas", () => {
  assert.equal(p("pagar renda 300€ amanhã").kind, "entry");
  assert.equal(p("pagar 10€ ao João").kind, "list");
});

test("várias linhas, vazias ignoradas, e limites", () => {
  assert.equal(parseCapture("- leite\n\n   \n* pão", now).length, 2);
  assert.equal(parseCapture("a\n".repeat(50), now).length, 20);
  assert.ok(p("x".repeat(500)).text.length <= 200);
  assert.equal(p("   "), null);
  assert.equal(p("amanhã").title, "amanhã");
});
