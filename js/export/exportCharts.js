// exportCharts.js
// Escolhe os gráficos do ficheiro Excel e faz as contas de cada um. Só entram os que têm dados.
// Puro (sem DOM nem estado), testável com node --test.

import { t, lang } from "../i18n.js";
import { addDays, toLocalDateString } from "../utils.js";
import { autoExpenses, lastMonths } from "../money/moneyCalc.js";
import { exercise } from "../gym/gymData.js";
import { kind, liftLog, work } from "../gym/gymModel.js";
import { mondayOf } from "../run/runPlan.js";

const DAYS = 30, WEEKS = 12, MONTHS = 6, LIFTS = 4;
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const shortDay = date => `${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;
// Tira os zeros do princípio: antes do primeiro registo não havia nada para mostrar.
const fromFirst = points => { const i = points.findIndex(p => p[1] > 0); return i < 0 ? [] : points.slice(i); };

function perDay(list, today, value) {
  const sums = new Map();
  for (const x of list) sums.set(x.date, (sums.get(x.date) ?? 0) + value(x));
  return fromFirst(Array.from({ length: DAYS }, (_, i) => { const date = addDays(today, i - DAYS + 1); return [{ date }, sums.has(date) ? round(sums.get(date)) : null]; }));
}
function perWeek(list, today, value) {
  const sums = new Map();
  for (const x of list) { const w = mondayOf(x.date); sums.set(w, (sums.get(w) ?? 0) + value(x)); }
  return fromFirst(Array.from({ length: WEEKS }, (_, i) => { const w = addDays(mondayOf(today), 7 * (i - WEEKS + 1)); return [shortDay(w), round(sums.get(w) ?? 0)]; }));
}

export function exportCharts(state, today) {
  const { agenda: { settings }, gym, run, money, car } = state;
  const line = (title, y, points) => ({ type: "line", title, x: t("Data"), y, points });
  const bar = (title, x, y, points) => ({ type: "bar", title, x, y, points });

  const weight = [...new Map([...state.weightHistory].sort((a, b) => a.date.localeCompare(b.date)).map(w => [w.date, w.weight]))].map(([date, kg]) => [{ date }, kg]);

  // Os exercícios com peso que fizeste em mais treinos.
  const count = new Map();
  for (const l of gym.logs) for (const id of new Set(l.list.map(e => e.id))) if (kind(id) === "kg") count.set(id, (count.get(id) ?? 0) + 1);
  const lifts = [...count].sort((a, b) => b[1] - a[1]).map(([id]) => {
    const e = exercise(id), byDate = new Map(liftLog(id, gym.logs).filter(x => x.load).map(x => [toLocalDateString(x.date), x.v]));
    return line(t("Força estimada: {0} (kg)", lang === "pt" ? e.name : e.en), t("Força estimada (kg)"), [...byDate].map(([date, v]) => [{ date }, v]));
  }).filter(c => c.points.length > 1).slice(0, LIFTS);

  const months = Array.from({ length: MONTHS }, (_, i) => { const d = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1); return toLocalDateString(d).slice(0, 7); });
  const auto = months.flatMap(ym => autoExpenses({ items: state.items, refuels: car.refuels, carExpenses: car.expenses, auto: { diary: settings.moneyAutoDiary, car: settings.moneyAutoCar } }, ym));
  const spent = lastMonths(money.transactions, auto, today.slice(0, 7), MONTHS).map(m => [`${m.ym.slice(5)}/${m.ym.slice(0, 4)}`, m.expense]);

  const day = t("Data"), week = t("Semana de");
  return [
    line(t("Peso (kg)"), t("Peso (kg)"), weight),
    bar(t("Calorias por dia, últimos 30 dias"), day, t("Calorias"), perDay(state.items, today, i => i.calories)),
    bar(t("Séries de treino por semana"), week, t("Séries"), perWeek(gym.logs, today, l => l.list.reduce((s, e) => s + (kind(e.id) === "cardio" ? 0 : work(e).length), 0))),
    ...lifts,
    bar(t("Km a correr ou a caminhar por semana"), week, "Km", perWeek(run.runs, today, r => r.km)),
    bar(t("Copos de água por dia, últimos 30 dias"), day, t("Copos"), perDay(state.water, today, w => w.glasses)),
    bar(t("Passos por dia, últimos 30 dias"), day, t("Passos"), perDay(state.steps, today, d => d.steps)),
    bar(t("Despesas por mês (€)"), t("Mês"), t("Despesas (€)"), fromFirst(spent)),
  ].filter(c => c.points.length > (c.type === "line" ? 1 : 0));
}
