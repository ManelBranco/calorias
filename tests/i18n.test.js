import test from "node:test";
import assert from "node:assert/strict";
import { useStrings, translateText, t, systemLang, lang } from "../js/i18n.js";

const rows = [
  ["Guardar", "Save", "Guardar"],
  ["Faltam {0} copos", "{0} glasses to go", "Faltan {0} vasos"],
  ["{0} de {1}", "{0} of {1}", "{0} de {1}"],
  ["Hoje · {0}", "Today · {0}", "Hoy · {0}"],
  ["Despesa", "Expense", "Gasto"],
];

test("i18n: fora do browser fica em português", () => {
  assert.equal(lang, "pt");
  useStrings(rows, "pt");
  assert.equal(translateText("Guardar"), "Guardar");
});

test("i18n: frases exatas e espaços das pontas", () => {
  useStrings(rows, "en");
  assert.equal(translateText("Guardar"), "Save");
  assert.equal(translateText("  Guardar\n"), "  Save\n");
  assert.equal(translateText("Coisa nova"), "Coisa nova");
  assert.equal(translateText("123"), "123");
});

test("i18n: moldes com partes que mudam, também traduzidas", () => {
  useStrings(rows, "en");
  assert.equal(translateText("Faltam 3 copos"), "3 glasses to go");
  assert.equal(translateText("Hoje · Despesa"), "Today · Expense");
  useStrings(rows, "es");
  assert.equal(translateText("Faltam 3 copos"), "Faltan 3 vasos");
  assert.equal(t("Faltam {0} copos", 2), "Faltan 2 vasos");
});

test("i18n: língua do sistema", () => {
  assert.equal(systemLang(["es-MX", "en"]), "es");
  assert.equal(systemLang(["pt-BR"]), "pt");
  assert.equal(systemLang(["fr-FR", "de"]), "en");
  assert.equal(systemLang([]), "en");
});
