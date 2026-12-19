import { test } from "node:test";
import assert from "node:assert/strict";
import { spokenToText } from "../js/today/voice.js";
import { parseCapture } from "../js/today/quickCapture.js";

const cases = {
  "dentista terça às 16 horas": "Dentista terça às 16h",
  "dentista terça às quatro e meia da tarde": "Dentista terça às 16h30",
  "jantar com a Ana às 9 da noite": "Jantar com a Ana às 21h",
  "reunião amanhã às 9 e 30": "Reunião amanhã às 9h30",
  "correr às sete da manhã": "Correr às 7h",
  "autocarro às 3 da manhã": "Autocarro às 3h00",
  "ginásio amanhã 18 horas": "Ginásio amanhã 18h",
  "dormir 8 horas": "Dormir 8 horas",
  "almoço 7 euros e 50 cêntimos": "Almoço 7,50€",
  "café um euro": "Café 1€",
  "almoço sete euros e meio": "Almoço 7,50€",
  "gastei 12,40 euros no lidl": "Gastei 12,40€ no lidl",
  "comprar leite e depois dentista terça às 16h": "Comprar leite\nDentista terça às 16h",
  "estudar depois de amanhã": "Estudar depois de amanhã",
  "almoço com o Rui ao meio-dia": "Almoço com o Rui às 12h",
  "": "",
};
for (const [said, text] of Object.entries(cases)) test(`voz: ${said || "(nada)"}`, () => assert.equal(spokenToText(said), text));

test("voz: o resultado vai parar ao sítio certo", () => {
  const p = parseCapture(spokenToText("dentista terça às quatro da tarde e depois almoço sete euros e meio e depois comprar leite"), new Date(2026, 11, 19, 10));
  assert.deepEqual(p.map(x => x.kind), ["entry", "expense", "list"]);
  assert.equal(p[0].date, "2026-12-22");
  assert.equal(p[0].startTime, "16:00");
  assert.equal(p[1].amount, 7.5);
});
