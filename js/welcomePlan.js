// welcomePlan.js
// As escolhas que a introdução faz pela pessoa: treinos do ginásio, plano de corrida e ideias de hábitos.
// Puro (sem DOM nem estado), testável com node --test.

import { startEx } from "./gym/gymModel.js";
import { previewPlan } from "./run/runPlan.js";
import { NO_GYM } from "./run/runModel.js";

// Cada ideia já leva a área e os dias (bits, domingo = 1).
export const HABIT_IDEAS = [
  { name: "Ler 10 minutos", area: "reading" },
  { name: "Estudar 30 minutos", area: "studies", days: 62 },
  { name: "Caminhar 20 minutos", area: "body" },
  { name: "Alongar 5 minutos", area: "body" },
  { name: "Comer fruta ou legumes", area: "body" },
  { name: "Sem telemóvel antes de dormir", area: "screen" },
  { name: "Falar com a família", area: "family" },
  { name: "Arrumar 10 minutos", area: "none" },
  { name: "Meditar", area: "none" },
];

// ---------- Ginásio ----------

export const MAX_GYM_DAYS = 6;
const GYM = {
  fullA: ["Corpo inteiro A", ["prensa", "press-disc", "pux", "curl-perna", "lat-hal", "crunch-maq"]],
  fullB: ["Corpo inteiro B", ["ext-perna", "romeno", "rem-cabo", "omb-maq", "martelo", "push-cabo"]],
  upper: ["Parte de cima", ["press-disc", "pux", "omb-maq", "rem-cabo", "lat-hal", "push-cabo", "martelo"]],
  lower: ["Pernas e abdominais", ["prensa", "romeno", "ext-perna", "curl-perna", "gem-pe", "crunch-cabo"]],
  push: ["Empurrar", ["supino", "inc-hal", "omb-hal", "lat-hal", "push-cabo"]],
  pull: ["Puxar", ["pux", "rem-cabo", "rem-hal", "fly-inv", "curl-inc", "martelo"]],
  legs: ["Pernas", ["agacha", "romeno", "prensa", "curl-perna", "gem-pe", "crunch-cabo"]],
};
const HOME = {
  fullA: ["Corpo inteiro A", ["bulgaro-pc", "flex", "d3165", "d3013", "d0276"]],
  fullB: ["Corpo inteiro B", ["d3470", "pike", "d3165", "d0815", "d0872"]],
  upper: ["Parte de cima", ["flex", "d3165", "pike", "d0815", "d0276"]],
  lower: ["Pernas e abdominais", ["bulgaro-pc", "d3013", "d3470", "gem-pc", "d0872"]],
};
const ORDER = {
  few: ["fullA", "fullB", "fullA"],
  many: ["upper", "lower", "upper", "lower", "upper", "lower"],
  ppl: ["push", "pull", "legs", "push", "pull", "legs"],
  five: ["push", "pull", "legs", "upper", "lower"],
};

// days: 0 = segunda. Até 3 dias é corpo inteiro; com mais, cada músculo descansa entre treinos.
export function gymPlan({ days, home = false, trained = false, time = null }) {
  const sorted = [...new Set(days)].sort((a, b) => a - b).slice(0, MAX_GYM_DAYS), n = sorted.length;
  const adv = trained && !home;
  const order = adv && (n === 3 || n === 6) ? ORDER.ppl : adv && n === 5 ? ORDER.five : n <= 3 ? ORDER.few : ORDER.many;
  const by = new Map();
  sorted.forEach((d, i) => by.set(order[i], [...(by.get(order[i]) ?? []), d]));
  return [...by].map(([key, on]) => {
    const [name, ids] = (home ? HOME : GYM)[key];
    return { name, days: on, time: time || null, ex: ids.map(startEx) };
  });
}

// ---------- Corrida ----------

export const RUN_GOALS = [5, 10, 15, 21.1];
// Quem ainda não corre começa em 1 km devagar.
export const FIRST_RUN = { nowKm: 1, nowMin: 9 };

// Se o objetivo for longe demais, diz qual é a maior distância que cabe num plano.
export function runDraft({ goalKm, nowKm, nowMin, perWeek, startDate }, gym = NO_GYM) {
  const pace = (nowMin * 60) / nowKm;
  if (!(nowKm >= 1 && nowKm <= 42.2) || !(pace >= 170 && pace <= 1500)) return { error: "numbers" };
  const make = km => ({ goalKm: km, targetMin: null, nowKm, nowMin, perWeek, startDate });
  const look = km => previewPlan({ id: "novo", ...make(km) }, gym);
  const p = look(goalKm);
  if (p.reached) return { error: "reached" };
  if (p.tooLong) return { error: "long", fits: RUN_GOALS.filter(km => km < goalKm && km > nowKm && !look(km).tooLong).at(-1) ?? null };
  return { plan: make(goalKm), weeks: p.weeks, endDate: p.endDate };
}
