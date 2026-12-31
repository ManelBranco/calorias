import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRequest, failureOf, isImage, parseMeal, MAX_IMAGE_CHARS } from "../supabase/functions/prato/meal.js";
import { mealTotal, scaleItem } from "../js/food/mealTotal.js";

const rice = { name: "Arroz", grams: 150, calories: 195, protein: 4, fat: 0.5, carbs: 42 };
const chicken = { name: "Frango", grams: 120, calories: 198, protein: 37.2, fat: 4.3, carbs: 0 };

test("foto: só aceita JPEG em base64 dentro do limite", () => {
  assert.equal(isImage("data:image/jpeg;base64,/9j/4AAQ"), true);
  assert.equal(isImage("https://exemplo.pt/foto.jpg"), false);
  assert.equal(isImage("data:image/svg+xml;base64,AAAA"), false);
  assert.equal(isImage(`data:image/jpeg;base64,${"A".repeat(MAX_IMAGE_CHARS)}`), false);
  assert.equal(isImage(null), false);
});

test("foto: pede a língua certa, com a foto e sem raciocínio", () => {
  const r = buildRequest({ image: "x", lang: "es", model: "m" });
  assert.match(r.messages[0].content, /Spanish/);
  assert.equal(r.messages[1].content[1].image_url.url, "x");
  assert.equal(r.chat_template_kwargs.enable_thinking, false);
  assert.match(buildRequest({ image: "x", lang: "??", model: "m" }).messages[0].content, /Portuguese/);
});

test("foto: lê a resposta e deita fora o que não faz sentido", () => {
  assert.deepEqual(parseMeal(JSON.stringify({ items: [rice] })), [rice]);
  assert.deepEqual(parseMeal("```json\n" + JSON.stringify({ items: [rice] }) + "\n```"), [rice]);
  assert.deepEqual(parseMeal(JSON.stringify({ items: [{ ...rice, calories: -1 }, { ...rice, name: " " }, { ...rice, fat: "muito" }, { ...rice, grams: 0 }] })), []);
  assert.deepEqual(parseMeal('{"items":[]}'), []);
  assert.deepEqual(parseMeal(`Aqui está: ${JSON.stringify({ items: [rice] })} Bom apetite!`), [rice]);
  assert.deepEqual(parseMeal({ items: [rice] }), [rice]);
  assert.equal(parseMeal(null), null);
  assert.equal(parseMeal("Isto é arroz"), null);
  assert.equal(parseMeal(undefined), null);
});

test("foto: distingue chave errada, quota do dia gasta e falhas passageiras", () => {
  assert.equal(failureOf(401, ""), "not_configured");
  assert.equal(failureOf(429, '{"errors":[{"code":3036,"message":"x"}]}'), "app_limit");
  assert.equal(failureOf(429, "You have used up your daily free allocation of 10,000 neurons"), "app_limit");
  assert.equal(failureOf(429, '{"errors":[{"code":3040}]}'), "upstream_failed");
  assert.equal(failureOf(500, ""), "upstream_failed");
});

test("foto: total da refeição", () => {
  assert.deepEqual(mealTotal([rice, chicken]), { name: "Arroz, Frango", quantity: 270, calories: 393, protein: 41.2, fat: 4.8, carbs: 42 });
  assert.deepEqual(mealTotal([]), { name: "", quantity: 0, calories: 0, protein: 0, fat: 0, carbs: 0 });
});

test("foto: mudar a quantidade ajusta tudo a partir da estimativa", () => {
  assert.deepEqual(scaleItem(rice, 300), { name: "Arroz", grams: 300, calories: 390, protein: 8, fat: 1, carbs: 84 });
  assert.deepEqual(scaleItem(rice, 150), rice);
  // Apagar o número (0) e escrever outro não perde os valores, porque a base não muda.
  assert.equal(scaleItem(rice, 0).calories, 0);
  assert.equal(scaleItem(rice, 75).calories, 97.5);
  assert.equal(scaleItem({ ...rice, grams: 0 }, 50).calories, 0);
  assert.deepEqual(mealTotal([scaleItem(rice, 75), chicken]), { name: "Arroz, Frango", quantity: 195, calories: 295.5, protein: 39.2, fat: 4.6, carbs: 21 });
});
