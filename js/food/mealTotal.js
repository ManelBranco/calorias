// Soma dos alimentos de uma refeição, no formato do formulário. Puro.
const KEYS = ["calories", "protein", "fat", "carbs"];

export function mealTotal(items) {
  const total = { name: items.map(i => i.name).join(", ").slice(0, 200), quantity: items.reduce((s, i) => s + i.grams, 0) };
  for (const key of KEYS) total[key] = Math.round(items.reduce((s, i) => s + i[key], 0) * 10) / 10;
  return total;
}
