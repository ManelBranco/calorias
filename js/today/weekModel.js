// weekModel.js
// Resumo da semana (segunda a domingo). Puro, testável com node --test.

import { addDays, parseLocalDate } from "../utils.js";
import { autoExpenses } from "../money/moneyCalc.js";

// À segunda-feira mostra ainda a semana que acabou ontem.
export function weekRange(today) {
  const dow = parseLocalDate(today).getDay();
  const start = addDays(today, dow === 1 ? -7 : -((dow + 6) % 7));
  return { start, end: addDays(start, 6) };
}

// O cartão aparece ao domingo e à segunda.
export const isSummaryDay = today => [0, 1].includes(parseLocalDate(today).getDay());

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

export function weekSummary({ items = [], water = [], entries = [], listItems = [], transactions = [], refuels = [], carExpenses = [], auto = {}, habits = [], checks = [], streakDays = [] }, { start, end }, today) {
  const last = end < today ? end : today;
  const inWeek = d => typeof d === "string" && d.slice(0, 10) >= start && d.slice(0, 10) <= last;
  const days = Math.round((parseLocalDate(last) - parseLocalDate(start)) / 86400000) + 1;

  const food = items.filter(i => inWeek(i.date));
  const foodDays = new Set(food.map(i => i.date)).size;
  const tasks = [...entries.filter(e => e.kind === "task" && inWeek(e.date)), ...listItems.filter(i => inWeek(i.dueDate))];
  const months = [...new Set([start.slice(0, 7), last.slice(0, 7)])];
  const spent = transactions.filter(t => t.kind === "expense" && inWeek(t.date)).reduce((s, t) => s + t.amount, 0)
    + months.flatMap(ym => autoExpenses({ items, refuels, carExpenses, auto }, ym)).filter(x => inWeek(x.date)).reduce((s, x) => s + x.amount, 0);
  const known = new Set(habits.map(h => h.id));
  const habitDone = new Set(checks.filter(c => c.done && inWeek(c.date) && known.has(c.habitId)).map(c => `${c.habitId}|${c.date}`));

  return {
    days,
    complete: streakDays.filter(d => d.complete && inWeek(d.date)).length,
    calories: foodDays ? Math.round(food.reduce((s, i) => s + (Number(i.calories) || 0), 0) / foodDays) : 0,
    foodDays,
    liters: round2(water.filter(w => inWeek(w.date)).reduce((s, w) => s + w.glasses * w.ml, 0) / 1000),
    tasksDone: tasks.filter(t => t.done).length, tasksTotal: tasks.length,
    habitsDone: habitDone.size,
    spent: round2(spent),
  };
}
