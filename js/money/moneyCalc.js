// moneyCalc.js
// Cálculos puros do Dinheiro: sem DOM, sem estado global.
import { EXPENSE_CATEGORIES } from "./moneyModel.js";

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const inMonth = (date, ym) => typeof date === "string" && date.slice(0, 7) === ym;
const pad = n => String(n).padStart(2, "0");

export function daysInMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

// Despesas automáticas do mês, somadas por dia e fonte. Só valores > 0.
export function autoExpenses({ items = [], refuels = [], carExpenses = [], auto = {} } = {}, ym) {
  const acc = new Map();
  const add = (source, category, date, value) => {
    const v = Number(value);
    if (!inMonth(date, ym) || !Number.isFinite(v) || v <= 0) return;
    const day = date.slice(0, 10);
    const key = `${source}|${day}`;
    const cur = acc.get(key) || { source, category, amount: 0, date: day };
    cur.amount += v;
    acc.set(key, cur);
  };
  if (auto.diary) for (const i of items) add("diary", "alimentacao", i.date, i.price);
  if (auto.car) {
    for (const r of refuels) add("car", "transportes", r.date, r.total);
    for (const e of carExpenses) add("car", "transportes", e.date, e.amount);
  }
  return [...acc.values()]
    .map(x => ({ ...x, amount: round2(x.amount) }))
    .filter(x => x.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source));
}

export function monthSummary(transactions = [], autoList = [], ym) {
  let income = 0, expense = 0;
  for (const t of transactions) {
    if (!inMonth(t.date, ym)) continue;
    if (t.kind === "income") income += t.amount; else expense += t.amount;
  }
  for (const a of autoList) if (inMonth(a.date, ym)) expense += a.amount;
  income = round2(income); expense = round2(expense);
  return { income, expense, balance: round2(income - expense) };
}

export function byCategory(transactions = [], autoList = [], budgets = [], ym) {
  const sums = new Map();
  const add = (c, v) => sums.set(c, (sums.get(c) || 0) + v);
  for (const t of transactions) if (t.kind === "expense" && inMonth(t.date, ym)) add(t.category, t.amount);
  for (const a of autoList) if (inMonth(a.date, ym)) add(a.category, a.amount);
  const limits = new Map(budgets.map(b => [b.category, b.limit]));
  const rows = [];
  EXPENSE_CATEGORIES.forEach((c, order) => {
    const amount = round2(sums.get(c.id) || 0);
    const limit = limits.has(c.id) ? limits.get(c.id) : null;
    if (amount <= 0 && limit === null) return;
    rows.push({ category: c.id, label: c.label, icon: c.icon, amount, limit, over: limit !== null && amount > limit, order });
  });
  rows.sort((a, b) => (b.amount > 0) - (a.amount > 0) || b.amount - a.amount || a.order - b.order);
  return rows.map(({ order, ...r }) => r);
}

export function paceSeries(transactions = [], autoList = [], budgets = [], ym, today) {
  const n = daysInMonth(ym);
  const daily = new Array(n).fill(0);
  const add = (date, v) => { if (inMonth(date, ym)) daily[Number(date.slice(8, 10)) - 1] += v; };
  for (const t of transactions) if (t.kind === "expense") add(t.date, t.amount);
  for (const a of autoList) add(a.date, a.amount);
  let last = n;
  if (today && today.slice(0, 7) === ym) last = Math.min(n, Number(today.slice(8, 10)));
  else if (today && today.slice(0, 7) < ym) last = 0;
  const days = Array.from({ length: n }, (_, i) => i + 1);
  const cumulative = [];
  let run = 0;
  for (let i = 0; i < last; i++) { run += daily[i]; cumulative.push(round2(run)); }
  const total = budgets.reduce((s, b) => s + b.limit, 0);
  if (total <= 0) return { days, cumulative, ideal: null, diff: null };
  const ideal = days.map(d => round2(total * d / n));
  const diff = last > 0 ? round2(cumulative[last - 1] - ideal[last - 1]) : 0;
  return { days, cumulative, ideal, diff };
}

export function lastMonths(transactions = [], autoList = [], endYm, count = 6) {
  const [y, m] = endYm.split("-").map(Number);
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const ym = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    const { income, expense } = monthSummary(transactions, autoList, ym);
    out.push({ ym, income, expense });
  }
  return out;
}

export function goalProgress(goal) {
  const target = Number(goal?.target) || 0;
  const saved = Number(goal?.saved) || 0;
  if (target <= 0) return { pct: 0, remaining: 0 };
  return { pct: Math.min(100, Math.max(0, round2(saved / target * 100))), remaining: round2(Math.max(0, target - saved)) };
}
