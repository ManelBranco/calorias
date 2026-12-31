// areasModel.js
// Áreas da vida (Estudos, Corpo, ...): a semana, a área mais parada e o que foi feito em cada dia.
// Puro (sem DOM nem estado), testável com node --test. Tudo sai da agenda, dos hábitos e das corridas.

import { addDays } from "../utils.js";
import { habitsOn } from "./streakModel.js";

export const MAX_GOALS = 12;
// A ordem é a prioridade. Cada pessoa pode mudar o nome, a ordem e pôr em pausa.
const DEFAULTS = [
  { id: "studies", name: "Estudos" },
  { id: "body", name: "Corpo" },
  { id: "social", name: "Vida académica" },
  { id: "screen", name: "Menos telemóvel" },
  { id: "family", name: "Família" },
  { id: "reading", name: "Leitura" },
  { id: "projects", name: "Projetos" },
];
export const AREA_IDS = DEFAULTS.map(a => a.id);
export const NO_AREA = "none";
export const defaultAreaName = id => DEFAULTS.find(a => a.id === id)?.name ?? "";

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function normalizeAreas(raw) {
  const seen = new Set();
  const list = (Array.isArray(raw) ? raw : []).filter(a => a && AREA_IDS.includes(a.id) && !seen.has(a.id) && seen.add(a.id));
  return [...list, ...DEFAULTS.filter(d => !seen.has(d.id))].map(a => {
    const name = seen.has(a.id) ? clean(a.name, 30) : "";
    return {
      id: a.id,
      name: name && name !== defaultAreaName(a.id) ? name : null, // null: o nome de origem, traduzido
      paused: a.paused === true,
      goals: (Array.isArray(a.goals) ? a.goals : []).map(g => clean(g, 140)).filter(Boolean).slice(0, MAX_GOALS),
    };
  });
}

// ---------- A área de cada coisa ----------

const WORDS = {
  studies: /\b(estud\w*|stud(y|ies|ying)|frequencias?|exam(e|es|en|enes|s)?|relatorios?)\b/,
  body: /\b(trein\w*|ginasio|gimnasio|gym|work ?out|entren\w*|correr|corridas?|run(ning)?|pernas|peito|push|pull|legs)\b/,
  social: /\b(praxes?|jantar(es)?|festas?|amig[oa]s?|convivio|dinner|party|friends?|fiestas?)\b/,
  screen: /\b(telemovel|telefone|ecra|phone|screen|movil|pantalla)\b/,
  family: /\b(familia|family|mae|pais?|avos?|mum|mom|dad|madre|padres?|abuel[oa]s?)\b/,
  reading: /\b(ler|livros?|leitura|boxe|read(ing)?|books?|boxing|leer|libros?|boxeo)\b/,
  projects: /\b(videos?|gravar|reels?|youtube|tiktok)\b/,
};
export function guessArea(title) {
  const s = String(title ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // "Jantar em família" é família, não saída com amigos.
  return ["family", ...AREA_IDS].find(id => WORDS[id].test(s)) ?? null;
}

export const normalizeArea = v => (v === NO_AREA || AREA_IDS.includes(v) ? v : null);
// Sem área escolhida, adivinha-se pelo nome; "none" foi escolhido pela pessoa.
export const areaOf = (area, title) => (area === NO_AREA ? null : area ?? guessArea(title));

// ---------- O que há entre dois dias ----------

// runs: corridas feitas; planned: as que o plano marca. Um evento fica feito quando passa.
export function itemsBetween({ start, end, today, clock = "00:00", entries = [], habits = [], checks = [], runs = [], planned = [], gym = [] }) {
  const out = [];
  const over = (date, endTime) => date < today || (date === today && !!endTime && endTime <= clock);
  for (const e of entries) {
    if (e.date < start || e.date > end) continue;
    const event = e.kind === "event";
    out.push({ source: "entry", id: e.id, date: e.date, time: e.startTime, title: e.title, area: areaOf(e.area, e.title), event, dated: true, done: event ? over(e.date, e.endTime) : e.done });
  }
  const done = new Set(checks.filter(c => c.done).map(c => c.key));
  for (let date = start; date <= end; date = addDays(date, 1)) {
    for (const h of habitsOn(habits, date, checks)) {
      out.push({ source: "habit", id: h.id, date, time: h.startTime, title: h.name, area: areaOf(h.area, h.name), event: h.event, dated: !!h.startTime, done: h.event ? over(date, h.endTime) : done.has(`${h.id}|${date}`) });
    }
  }
  const within = r => r.date >= start && r.date <= end;
  runs.filter(within).forEach(r => out.push({ source: "run", id: r.id, date: r.date, time: null, title: r.walk ? "Caminhada" : "Corrida", area: "body", event: false, done: true }));
  const ran = new Set(runs.map(r => r.date));
  planned.filter(r => within(r) && !ran.has(r.date)).forEach(r => out.push({ source: "run", id: null, date: r.date, time: null, title: r.kind === "walk" ? "Caminhada" : "Corrida", area: "body", event: false, done: false }));
  gym.filter(within).forEach(g => out.push({ source: "gym", id: g.id, date: g.date, time: g.time ?? null, title: g.name, area: "body", event: false, done: g.done === true }));
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99") || a.title.localeCompare(b.title));
}

// Uma linha por área, pela ordem de prioridade. cells: segunda a domingo.
export function areaWeeks(areas, items, monday, today) {
  return areas.map(area => {
    const own = items.filter(i => i.area === area.id);
    return {
      ...area, items: own, done: own.filter(i => i.done).length, total: own.length,
      // Só o que tinha lugar marcado na agenda: um hábito sem hora não faz de uma área parada.
      missed: own.filter(i => i.dated && !i.done && !i.event && i.date < today),
      cells: Array.from({ length: 7 }, (_, d) => {
        const date = addDays(monday, d);
        const list = own.filter(i => i.date === date);
        return !list.length ? "none" : list.every(i => i.done) ? "done" : date < today ? "missed" : "planned";
      }),
    };
  });
}

// A mais importante das que têm coisas marcadas que ficaram por fazer.
export const stalledArea = weeks => weeks.find(a => !a.paused && a.missed.length) ?? null;
