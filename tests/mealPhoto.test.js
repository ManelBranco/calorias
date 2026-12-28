import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRequest, isImage, parseMeal, MAX_IMAGE_CHARS } from "../supabase/functions/prato/meal.js";
import { mealTotal } from "../js/food/mealTotal.js";

const rice = { name: "Arroz", grams: 150, calories: 195, protein: 4, fat: 0.5, carbs: 42 };
const chicken = { name: "Frango", grams: 120, calories: 198, protein: 37.2, fat: 4.3, carbs: 0 };

test("foto: só aceita JPEG em base64 dentro do limite", () => {
  assert.equal(isImage("data:image/jpeg;base64,/9j/4AAQ"), true);
  assert.equal(isImage("https://exemplo.pt/foto.jpg"), false);
  assert.equal(isImage("data:image/svg+xml;base64,AAAA"), false);
  assert.equal(isImage(`data:image/jpeg;base64,${"A".repeat(MAX_IMAGE_CHARS)}`), false);
  assert.equal(isImage(null), false);
});

test("foto: pede a língua certa e fornecedores que não guardam a foto", () => {
  const r = buildRequest({ image: "x", lang: "es", model: "m" });
  assert.match(r.messages[0].content, /Spanish/);
  assert.equal(r.provider.data_collection, "deny");
  assert.match(buildRequest({ image: "x", lang: "??", model: "m" }).messages[0].content, /Portuguese/);
});

test("foto: lê a resposta e deita fora o que não faz sentido", () => {
  assert.deepEqual(parseMeal(JSON.stringify({ items: [rice] })), [rice]);
  assert.deepEqual(parseMeal("```json\n" + JSON.stringify({ items: [rice] }) + "\n```"), [rice]);
  assert.deepEqual(parseMeal(JSON.stringify({ items: [{ ...rice, calories: -1 }, { ...rice, name: " " }, { ...rice, fat: "muito" }, { ...rice, grams: 0 }] })), []);
  assert.deepEqual(parseMeal('{"items":[]}'), []);
  assert.equal(parseMeal("Isto é arroz"), null);
  assert.equal(parseMeal(undefined), null);
});

test("foto: total da refeição", () => {
  assert.deepEqual(mealTotal([rice, chicken]), { name: "Arroz, Frango", quantity: 270, calories: 393, protein: 41.2, fat: 4.8, carbs: 42 });
  assert.deepEqual(mealTotal([]), { name: "", quantity: 0, calories: 0, protein: 0, fat: 0, carbs: 0 });
});
