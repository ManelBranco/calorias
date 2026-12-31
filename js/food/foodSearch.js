// Pesquisa de alimentos neste aparelho: genéricos e os que já registaste. Puro.
// Não liga a acentos, maiúsculas, ordem das palavras, plural nem cozido/cozida.
import { GENERIC_FOODS } from "./genericFoods.js";

const SMALL_WORDS = new Set(["de", "da", "do", "das", "dos", "com", "em", "e", "a", "o", "ao", "no", "na", "para"]);
const MAX_LOCAL = 25;

const plain = text => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Reduz a palavra a uma raiz simples: feijões/feijão, nozes/noz, cozidas/cozido.
function stem(word) {
  let w = word;
  if (w.length > 3) {
    w = w.replace(/(oes|aes|aos)$/, "ao").replace(/([aeou])is$/, "$1l").replace(/ns$/, "m").replace(/([rz])es$/, "$1").replace(/s$/, "");
  }
  return w.length > 4 ? w.replace(/a$|(?<!a)o$/, "") : w; // cozida/cozido, mas limão fica diferente de lima
}

const words = text => plain(text).split(/[^a-z0-9]+/).filter(w => w && !SMALL_WORDS.has(w));
export const tokens = text => words(text).map(stem);

// Pontos de um alimento, ou 0 se faltar alguma das palavras procuradas.
// A palavra inteira compara-se pela raiz; o começo de palavra, tal como foi escrito.
function score(food, typed) {
  const query = typed.map(stem);
  const nameWords = words(food.name), aliasWords = words(food.aliases);
  const name = nameWords.map(stem), aliases = aliasWords.map(stem);
  let points = 0;
  for (let i = 0; i < typed.length; i++) {
    if (name.includes(query[i])) points += 8;
    else if (aliases.includes(query[i])) points += 6;
    else if (nameWords.some(w => w.startsWith(typed[i]))) points += 3;
    else if (aliasWords.some(w => w.startsWith(typed[i]))) points += 2;
    else return 0;
  }
  if (name[0] === query[0]) points += 1;
  if (name.length === query.length && query.every(w => name.includes(w))) points += 2; // é mesmo isto
  if (food.name.includes(", ")) points -= 4; // refeição inteira vinda da foto
  return Math.max(points, 1);
}

// Os que têm todas as palavras, do melhor para o pior. Os empates ficam pela ordem recebida.
export function rankFoods(foods, query) {
  const typed = words(query);
  if (!typed.length) return [];
  return foods.map((food, i) => ({ food, i, points: score(food, typed) }))
    .filter(r => r.points > 0)
    .sort((a, b) => b.points - a.points || a.i - b.i)
    .map(r => r.food);
}

const keyOf = name => plain(name).trim().replace(/\s+/g, " ");

// Alimentos que já registaste, por 100 g. Vêm do diário, que está na conta, e do histórico deste aparelho.
export function ownFoods(items = [], history = []) {
  const newestFirst = [...items].reverse().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const seen = new Map();
  for (const item of [...newestFirst, ...history]) {
    const key = keyOf(item.name);
    if (!key || !(item.quantity > 0) || seen.has(key)) continue;
    const per100 = value => Math.round(((value || 0) * 1000) / item.quantity) / 10;
    seen.set(key, {
      name: item.name, isOwn: true, barcode: item.barcode || "", packageQuantity: item.packageQuantity || null,
      calories: Math.round(((item.calories || 0) * 100) / item.quantity),
      protein: per100(item.protein), fat: per100(item.fat), carbs: per100(item.carbs),
    });
  }
  return [...seen.values()];
}

const generics = new Map(GENERIC_FOODS.map(f => [keyOf(f.name), f]));

// Um genérico registado tal e qual não é um alimento novo (a tolerância cobre os arredondamentos de doses pequenas).
function isPlainGeneric(food) {
  const g = generics.get(keyOf(food.name));
  return !!g && Math.abs(g.calories - food.calories) <= Math.max(3, g.calories * 0.05);
}

export function searchLocalFoods(query, { items = [], history = [] } = {}) {
  if (String(query ?? "").trim().length < 2) return [];
  const own = ownFoods(items, history).filter(f => !isPlainGeneric(f));
  return rankFoods([...own, ...GENERIC_FOODS], query).slice(0, MAX_LOCAL);
}
