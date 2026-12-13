import { getDatesForLast7Days } from "./utils.js";

// Alimentos e totais dos 7 dias que terminam em referenceDateStr (inclusive).
export function calculateWeeklyStats(items, referenceDateStr) {
  const last7Days = new Set(getDatesForLast7Days(referenceDateStr));
  const weeklyItems = items.filter(item => last7Days.has(item.date));
  const totalCalories = weeklyItems.reduce((sum, item) => sum + (item.calories || 0), 0);
  const totalSpent = weeklyItems.reduce((sum, item) => sum + (item.price || 0), 0);

  return {
    averageCalories: Math.round(totalCalories / 7),
    totalSpent,
    weeklyItems,
  };
}

// Calorias dia-a-dia dos últimos 7 dias (para o gráfico de barras + linha de média)
export function calculateDailyCaloriesLast7Days(items, referenceDateStr) {
  const last7Days = getDatesForLast7Days(referenceDateStr);
  const totalsByDay = Object.fromEntries(last7Days.map(d => [d, 0]));

  items.forEach(item => {
    if (totalsByDay[item.date] !== undefined) totalsByDay[item.date] += item.calories || 0;
  });

  const values = last7Days.map(d => Math.round(totalsByDay[d]));
  const average = Math.round(values.reduce((a, b) => a + b, 0) / values.length);

  return { labels: last7Days, values, average };
}

// Lista de compras: para cada favorito, quanto se consumiu e gastou na semana.
export function generateShoppingList(weeklyItems, favorites) {
  const list = favorites.map(fav => {
    const consumed = weeklyItems.filter(i => i.name === fav.name);
    return {
      ...fav,
      weeklyQuantity: consumed.reduce((sum, i) => sum + (i.quantity || 0), 0),
      weeklyCost: consumed.reduce((sum, i) => sum + (i.price || 0), 0),
    };
  });

  // Do alimento em que gastas mais dinheiro para o que gastas menos.
  return list.sort((a, b) => b.weeklyCost - a.weeklyCost);
}
