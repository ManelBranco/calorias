// runFormat.js
// Textos da Corrida: quilómetros, tempos, dias e nomes das corridas.

import { locale, lang, t, dayNames, capitalize } from "../i18n.js";
import { parseLocalDate, todayLocal, addDays } from "../utils.js";

const kmFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
export const km = x => kmFormat.format(x);
const pad = n => String(n).padStart(2, "0");

// 1725 -> "28:45"; 4000 -> "1:06:40"
export function clock(secs) {
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });
const dayShort = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" });
export const longDate = date => dayMonth.format(parseLocalDate(date));
export const shortDate = date => dayShort.format(parseLocalDate(date));

// Segunda primeiro.
const mondayFirst = list => [...list.slice(1), list[0]];
export const DAY_LONG = mondayFirst((lang === "pt" ? ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] : dayNames().map(capitalize)));
export const DAY_SHORT = DAY_LONG.map(d => d.slice(0, 3));
export const dayIndex = date => (parseLocalDate(date).getDay() + 6) % 7;

export function whenLabel(date) {
  const today = todayLocal();
  if (date === today) return t("Hoje");
  if (date === addDays(today, 1)) return t("Amanhã");
  return `${DAY_LONG[dayIndex(date)]}, ${shortDate(date)}`;
}

export const KIND_LABELS = { easy: "Corrida leve", long: "Corrida longa", tempo: "Corrida a ritmo", goal: "Dia do objetivo", walk: "Caminhada" };
export const goalLabel = plan => (plan.targetMin ? t("{0} km em {1} min", km(plan.goalKm), km(plan.targetMin)) : `${km(plan.goalKm)} km`);
