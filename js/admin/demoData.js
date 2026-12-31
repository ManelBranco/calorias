// demoData.js
// Dados inventados para gravar vídeos: nunca vão para a conta.
// Puro, testável com node --test.

import { addDays } from "../utils.js";

export const DEMO_DEFAULTS = {
  flameDays: 100, todayDone: true,
  waterGoal: 8, glasses: 6,
  goalCalories: 2400, eatenCalories: 1650,
  income: 850, spent: 312.4,
  habits: "Treinar\nLer 10 minutos\nMeditar", habitsDone: 2,
  tasks: "Entregar trabalho de Física\nComprar presente da Ana\nLigar ao avô", tasksDone: 1,
  theme: "light",
};

const id = () => globalThis.crypto.randomUUID();
const intIn = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const lines = text => (Array.isArray(text) ? text.map(String) : String(text ?? "").split("\n")).map(s => s.trim()).filter(Boolean);

export function normalizeDemo(raw = {}) {
  const d = DEMO_DEFAULTS;
  const habits = lines(raw.habits ?? d.habits).slice(0, 8).map(s => s.slice(0, 60));
  const tasks = lines(raw.tasks ?? d.tasks).slice(0, 8).map(s => s.slice(0, 200));
  const waterGoal = intIn(raw.waterGoal, 1, 40, d.waterGoal);
  const goalCalories = intIn(raw.goalCalories, 1200, 4500, d.goalCalories);
  return {
    flameDays: intIn(raw.flameDays, 0, 999, d.flameDays),
    todayDone: raw.todayDone === undefined ? d.todayDone : !!raw.todayDone,
    waterGoal, glasses: intIn(raw.glasses, 0, 60, d.glasses),
    goalCalories, eatenCalories: intIn(raw.eatenCalories, 0, 9999, d.eatenCalories),
    income: Math.max(0, Math.round(Number(raw.income ?? d.income) * 100) / 100 || 0),
    spent: Math.max(0, Math.round(Number(raw.spent ?? d.spent) * 100) / 100 || 0),
    habits, habitsDone: intIn(raw.habitsDone, 0, habits.length, Math.min(d.habitsDone, habits.length)),
    tasks, tasksDone: intIn(raw.tasksDone, 0, tasks.length, Math.min(d.tasksDone, tasks.length)),
    theme: raw.theme === "dark" ? "dark" : "light",
  };
}

// Perfil que dá aproximadamente o objetivo de calorias pedido (Mifflin-St Jeor, homem, 22 anos).
function profileFor(goalCalories) {
  const multiplier = 1.55;
  const weight = Math.min(140, Math.max(45, Math.round(((goalCalories / multiplier) - 6.25 * 180 + 5 * 22 - 5) / 10)));
  return { gender: "male", age: 22, weight, height: 180, activity: "moderate", goal: "maintain", macroPlan: "moderate" };
}

const MEALS = [["breakfast", "Iogurte com granola", 0.25], ["lunch", "Frango com arroz", 0.45], ["dinner", "Salmão com legumes", 0.3]];

// Devolve o estado guardado (o mesmo formato do localStorage) para a demonstração.
export function buildDemoState(raw, today) {
  const o = normalizeDemo(raw);
  const items = [];
  const food = (date, meal, name, calories) => items.push({ id: id(), name, calories, protein: Math.round(calories * 0.07), fat: Math.round(calories * 0.03), carbs: Math.round(calories * 0.11), price: Math.round(calories * 0.3) / 100, quantity: 1, date, meal });

  // Hoje: as refeições somam o que foi pedido.
  let left = o.eatenCalories;
  MEALS.forEach(([meal, name, share], i) => {
    if (left <= 0) return;
    const kcal = i === MEALS.length - 1 ? left : Math.min(left, Math.round(o.eatenCalories * share));
    left -= kcal;
    food(today, meal, name, kcal);
  });

  // Os dias da chama: concluídos até ontem (ou até hoje), com refeições para o ano em dias.
  const streakDays = [];
  const first = o.todayDone ? 0 : 1;
  for (let i = first; i < o.flameDays + first; i++) {
    const date = addDays(today, -i);
    streakDays.push({ date, complete: true, rest: false, restored: false });
    if (i > 0) MEALS.forEach(([meal, name, share]) => food(date, meal, name, Math.round(o.goalCalories * share * (0.9 + ((i * 7) % 5) / 20))));
  }
  if (!o.todayDone) streakDays.push({ date: today, complete: false, rest: false, restored: false });

  const water = [{ date: today, glasses: o.glasses, ml: 250 }];
  for (let i = 1; i < Math.min(o.flameDays, 30) + 1; i++) water.push({ date: addDays(today, -i), glasses: o.waterGoal, ml: 250 });

  const steps = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, -i), steps: [6240, 9120, 7480, 8310, 5960, 10240, 8050][i] }));

  const habits = o.habits.map((name, position) => ({ id: id(), name, days: 127, position }));
  const habitChecks = habits.slice(0, o.habitsDone).map(h => ({ key: `${h.id}|${today}`, habitId: h.id, date: today, done: true }));
  // Os dias de trás, para as áreas e o resumo do mês não aparecerem vazios.
  for (let i = 1; i < Math.min(o.flameDays, 30) + first; i++) {
    const date = addDays(today, -i);
    habits.forEach((h, n) => { if ((i + n) % 4) habitChecks.push({ key: `${h.id}|${date}`, habitId: h.id, date, done: true }); });
  }

  const entries = o.tasks.map((title, i) => ({ id: id(), kind: "task", title, date: today, startTime: i === 0 ? "18:00" : null, endTime: null, done: i < o.tasksDone, notes: "" }));

  const ym = today.slice(0, 7);
  const day = n => `${ym}-${String(Math.min(n, Number(today.slice(8, 10)))).padStart(2, "0")}`;
  const transactions = [];
  if (o.income) transactions.push({ id: id(), kind: "income", amount: o.income, category: "salario", date: day(1), note: "Mesada" });
  if (o.spent) {
    const parts = [["transportes", 0.35, "Passe"], ["lazer", 0.25, "Cinema"], ["alimentacao", 0.4, "Supermercado"]];
    let rest = o.spent;
    parts.forEach(([category, share, note], i) => {
      const amount = i === parts.length - 1 ? Math.round(rest * 100) / 100 : Math.round(o.spent * share * 100) / 100;
      rest -= amount;
      if (amount > 0) transactions.push({ id: id(), kind: "expense", amount, category, date: day(3 + i * 4), note });
    });
  }

  // Um plano de 5 para 10 km, na segunda semana.
  const planId = id();
  const start = addDays(today, -((new Date(`${today}T12:00:00`).getDay() + 6) % 7) - 7);
  const run = {
    plans: [{ id: planId, goalKm: 10, targetMin: null, nowKm: 5, nowMin: 38, perWeek: 3, startDate: start, status: "active", createdAt: `${start}T08:00:00.000Z` }],
    runs: [[1, 3, 1500], [3, 2.5, 1230], [5, 5, 2400]].map(([d, km, secs]) => ({ id: id(), planId, date: addDays(start, d), km, secs, createdAt: `${addDays(start, d)}T18:00:00.000Z` })),
  };

  // Push, Pull e Pernas nas últimas quatro semanas, a subir de peso aos poucos.
  const PLAN = [
    ["Push", 0, [["supino", 50, 8], ["press-disc", 40, 10], ["lat-hal", 8, 12]]],
    ["Pull", 2, [["pux", 45, 10], ["rem-cabo", 40, 10], ["curl-cabo", 15, 12]]],
    ["Pernas", 4, [["prensa", 100, 10], ["romeno", 50, 8], ["ext-perna", 35, 12]]],
  ];
  const monday = addDays(start, 7);
  const workouts = PLAN.map(([name, d, ex]) => ({ id: id(), name, days: [d], time: "14:00", createdAt: `${start}T08:00:00.000Z`, ex: ex.map(([ex, kg, reps]) => ({ id: ex, n: 3, rest: 90, kg, reps })) }));
  const logs = [];
  for (let w = 4; w >= 0; w--) {
    workouts.forEach(({ id: workoutId, name, days, ex }) => {
      const date = addDays(monday, days[0] - 7 * w);
      if (date >= today) return;
      const list = ex.map(e => ({ id: e.id, n: 3, sets: Array.from({ length: 3 }, (_, j) => ({ kg: e.kg - 2.5 * Math.ceil(w / 2), reps: e.reps - (w % 2 && j === 2 ? 1 : 0) })) }));
      logs.push({ id: id(), workoutId, name, date, time: "14:00", min: 55, list, createdAt: `${date}T15:00:00.000Z` });
    });
  }
  const measures = [[28, 84], [14, 83.5], [1, 83]].map(([ago, value]) => ({ id: id(), kind: "cintura", date: addDays(today, -ago), value }));
  const gym = { workouts, logs, measures, prefs: { goals: {}, prio: ["dorsais"], notes: {} }, session: null };

  return {
    profile: profileFor(o.goalCalories),
    items, weightHistory: [], favorites: [], history: [],
    theme: o.theme, ownerId: null,
    agenda: {
      entries, lists: [], listItems: [],
      settings: { sleepMinutes: 480, prepMinutes: 60, freeDayBedtime: "23:30", defaultListsCreated: true, hasTimetable: false, moneyAutoDiary: false, moneyAutoCar: false, waterGoal: o.waterGoal, glassMl: 250, streakWater: true, streakFood: true, stepGoal: 8000, gymDays: "gngnlnn" },
      timetable: { events: [], fetchedAt: null },
    },
    car: { cars: [], refuels: [], expenses: [], activeCarId: null },
    money: { transactions, budgets: [], goals: [], month: ym },
    water, steps, habits, habitChecks, streakDays, run, gym,
    welcomed: true,
  };
}
