import { test } from "node:test";
import assert from "node:assert/strict";
import { GENERIC_FOODS } from "../js/food/genericFoods.js";
import { ownFoods, rankFoods, searchLocalFoods, tokens } from "../js/food/foodSearch.js";
import { brandLabel, parseOffHits } from "../js/api.js";

const top = q => searchLocalFoods(q)[0]?.name;

test("pesquisa: os genéricos do dia a dia aparecem em primeiro", () => {
  const expected = {
    "arroz": "Arroz branco cozido",
    "arroz cozido": "Arroz branco cozido",
    "arroz integral": "Arroz integral cozido",
    "frango": "Frango assado com pele",
    "couve": "Couve crua",
    "lima": "Lima",
    "limao": "Limão",
    "frango grelhado": "Peito de frango grelhado",
    "peito de frango": "Peito de frango grelhado",
    "ovo": "Ovo cozido",
    "ovo cozido": "Ovo cozido",
    "banana": "Banana",
    "massa": "Massa cozida",
    "esparguete": "Massa cozida",
    "batata": "Batata cozida",
    "batata doce": "Batata-doce cozida",
    "bife de vaca": "Bife de vaca grelhado",
    "carne picada": "Carne de vaca picada magra crua (5% gordura)",
    "atum": "Atum em água (lata)",
    "grao": "Grão-de-bico cozido",
    "leite": "Leite gordo",
    "azeite": "Azeite",
    "mel": "Mel",
    "pão de forma": "Pão de forma branco",
    "lombo de porco": "Lombo de porco assado",
    "costeletas": "Costeleta de porco grelhada",
    "fiambre": "Fiambre",
    "cafe": "Café",
    "sal": "Sal",
    "sardinhas": "Sardinha grelhada",
    "pescada": "Pescada cozida",
    "mozzarella": "Queijo mozzarella",
    "queijo creme": "Queijo creme",
    "borrego": "Borrego assado sem gordura",
    "vitela": "Vitela assada",
    "presunto": "Presunto",
    "salsichas": "Salsicha tipo frankfurt",
    "hummus": "Húmus caseiro",
    "tofu": "Tofu",
    "esparguete à bolonhesa": "Massa à bolonhesa",
    "sopa de legumes": "Sopa de legumes caseira",
    "skyr": "Skyr natural",
    "carne de coelho": "Coelho estufado",
    "carne de javali": "Javali assado",
    "feijoada": "Feijoada (estimativa)",
    "cozido à portuguesa": "Cozido à portuguesa (estimativa)",
  };
  for (const [query, name] of Object.entries(expected)) assert.equal(top(query), name, query);
});

test("pesquisa: acentos, maiúsculas, singular, plural e género dão o mesmo", () => {
  for (const [a, b] of [
    ["maca", "maçã"], ["MAÇÃS", "maçã"], ["feijao", "feijões"], ["pao", "pães"], ["ovos cozidos", "ovo cozido"],
    ["bananas", "banana"], ["frango grelhada", "frango grelhado"], ["noz", "nozes"], ["limoes", "limão"],
    ["camaroes", "camarão"], ["cereal", "cereais"], ["iogurtes naturais", "iogurte natural"], ["batata-doce", "batata doce"],
  ]) {
    assert.ok(top(a), a);
    assert.equal(top(a), top(b), `${a} = ${b}`);
  }
});

test("pesquisa: a ordem das palavras não conta e serve a palavra a meio", () => {
  assert.equal(top("cozido arroz"), "Arroz branco cozido");
  assert.equal(top("arro"), "Arroz branco cozido");
  assert.equal(top("arroz coz"), "Arroz branco cozido");
  assert.deepEqual(searchLocalFoods("grelos").map(f => f.name), ["Grelos de nabo cozidos"]); // e não "grelhado"
  assert.deepEqual(searchLocalFoods("xyzabc"), []);
  assert.deepEqual(searchLocalFoods("a"), []);
  assert.deepEqual(searchLocalFoods("de"), []);
  assert.deepEqual(tokens("  Pão-de-Forma, (torrado) "), tokens("pao forma torrado"));
});

test("genéricos: nomes únicos, sem vazios e calorias a bater com os macros", () => {
  assert.ok(GENERIC_FOODS.length > 500);
  assert.equal(new Set(GENERIC_FOODS.map(f => f.name)).size, GENERIC_FOODS.length);
  const refs = GENERIC_FOODS.map(f => f.ref).filter(ref => ref !== "receita"); // receita: estimativa a partir dos ingredientes
  assert.equal(new Set(refs).size, refs.length);
  for (const f of GENERIC_FOODS) {
    assert.match(String(f.ref), /^(\d{6}|[A-Z][0-9A-Z]{6}|receita)$/, f.name); // USDA ou BLS
    for (const key of ["calories", "protein", "fat", "carbs"]) assert.ok(Number.isFinite(f[key]) && f[key] >= 0, `${f.name}: ${key}`);
    assert.ok(f.protein + f.fat + f.carbs <= 102, f.name);
    // O álcool tem calorias fora dos macros; a fibra conta nos hidratos e dá menos.
    if (/vinho|cerveja|sidra|whisky|vodka|gin$|farelo|cacau em pó/i.test(f.name)) continue;
    const fromMacros = 4 * f.protein + 9 * f.fat + 4 * f.carbs;
    assert.ok(Math.abs(fromMacros - f.calories) <= Math.max(25, fromMacros * 0.36), `${f.name}: ${f.calories} vs ${fromMacros}`);
  }
});

const item = (name, extra = {}) => ({ name, quantity: 200, calories: 300, protein: 20, fat: 10, carbs: 30, barcode: "", date: "2026-12-01", ...extra });

test("os teus alimentos: vêm do diário, por 100 g e só uma vez, o mais recente", () => {
  const items = [item("Bolo da avó"), item("bolo da avo", { date: "2026-12-20", calories: 500 }), item("Sem quantidade", { quantity: 0 })];
  const own = ownFoods(items, [item("Papa da tia")]);
  assert.deepEqual(own.map(f => [f.name, f.calories]), [["bolo da avo", 250], ["Papa da tia", 150]]);
  assert.equal(own[0].protein, 10);
  assert.equal(own[0].isOwn, true);
  assert.equal(searchLocalFoods("bolo avó", { items })[0].name, "bolo da avo");
});

test("os teus alimentos: um genérico já registado não aparece repetido", () => {
  const rice = GENERIC_FOODS[0];
  const same = item(rice.name, { quantity: 100, calories: rice.calories, protein: rice.protein, fat: rice.fat, carbs: rice.carbs });
  const names = searchLocalFoods("arroz branco cozido", { items: [same] }).map(f => f.name);
  assert.equal(names.filter(n => n === rice.name).length, 1);
  // Com valores mudados à mão é outro alimento, e o dele vem primeiro.
  const changed = searchLocalFoods("arroz branco cozido", { items: [{ ...same, calories: 180 }] });
  assert.equal(changed[0].isOwn, true);
  assert.equal(changed[1].isOwn, undefined);
});

test("os teus alimentos: refeições da foto não passam à frente do genérico", () => {
  const found = searchLocalFoods("arroz", { items: [item("Arroz, Frango, Salada")] });
  assert.equal(found[0].name, "Arroz branco cozido");
});

test("Open Food Facts: marcas legíveis, produtos sem energia fora, os que batem primeiro", () => {
  assert.equal(brandLabel(["xx:pingo-doce", "xx:Nat"]), "pingo doce");
  assert.equal(brandLabel(undefined), "");
  const hits = [
    { product_name: "Flan de Huevo", nutriments: { "energy-kcal_100g": 143 } },
    { product_name: "Ovo", nutriments: {} },
    { product_name: "Ovos Brancos", brands: ["xx:santa-maria"], nutriments: { "energy-kcal_100g": 146, proteins_100g: 12 } },
    { nutriments: { "energy-kcal_100g": 10 } },
    { product_name: "Água de ovo", nutriments: { "energy-kcal_100g": 0 } },
  ];
  assert.deepEqual(parseOffHits(hits).map(f => f.name), ["Flan de Huevo", "Ovos Brancos", "Água de ovo"]);
  assert.deepEqual(rankFoods(parseOffHits(hits), "ovo").map(f => f.name), ["Ovos Brancos", "Água de ovo"]);
  assert.equal(parseOffHits(hits)[1].source, "OFF - santa maria");
  assert.deepEqual(parseOffHits(null), []);
});
