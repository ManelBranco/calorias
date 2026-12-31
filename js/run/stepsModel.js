// stepsModel.js
// Passos por dia. Puro (sem DOM nem estado), testável com node --test.

import { addDays } from "../utils.js";

export const MAX_STEPS = 100000; // igual ao limite da tabela step_days
export const GOAL = { min: 500, max: MAX_STEPS };

export function normalizeStepDay(raw) {
  if (!raw || typeof raw !== "object") return null;
  const date = typeof raw.date === "string" ? raw.date.slice(0, 10) : "";
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return null;
  const n = Number(raw.steps);
  if (raw.steps === null || raw.steps === "" || !Number.isFinite(n) || n < 0) return null;
  return { date, steps: Math.min(MAX_STEPS, Math.round(n)) };
}

// Um registo por dia (o último ganha).
export function validateSteps(raw) {
  const byDate = new Map((Array.isArray(raw) ? raw : []).map(normalizeStepDay).filter(Boolean).map(d => [d.date, d]));
  return [...byDate.values()];
}

// null = sem objetivo.
export function normalizeStepGoal(value) {
  const n = Number(value);
  return value !== null && value !== "" && Number.isInteger(n) && n >= GOAL.min && n <= GOAL.max ? n : null;
}

// O que a pessoa escreve: "8000", "8 000" e "8.000" são oito mil. NaN se não for um número inteiro.
export function parseSteps(text) {
  const s = String(text).trim();
  return /^\d+$/.test(s) || /^\d{1,3}([ .,\u00a0\u202f]\d{3})+$/.test(s) ? Number(s.replace(/\D/g, "")) : NaN;
}

export const stepsOn = (steps, date) => steps.find(d => d.date === date)?.steps ?? 0;

// Os últimos 7 dias, do mais antigo para hoje. share: altura da barra; line: altura do objetivo.
export function stepWeek(steps, today, goal) {
  const days = Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, steps: stepsOn(steps, date) }; });
  const top = Math.max(goal ?? 0, ...days.map(d => d.steps)) || 1;
  const walked = days.filter(d => d.steps > 0);
  return {
    days: days.map(d => ({ ...d, share: d.steps / top, reached: !!goal && d.steps >= goal })),
    line: goal ? goal / top : null,
    average: walked.length ? Math.round(walked.reduce((sum, d) => sum + d.steps, 0) / walked.length) : 0,
  };
}

// Vale a pena voltar a ver esse dia? Só se ainda não está aceso e os passos já chegam ao objetivo.
export const lateStepsCount = (streakDays, date, steps, goal) =>
  !!goal && steps >= goal && !streakDays.some(d => d.date === date && d.complete);

// Junta o que chegou da conta (só dos dias pedidos) sem estragar o que ainda está por enviar daqui.
export function mergeRecent(local, remote, from, pending) {
  const keep = local.filter(d => d.date < from || pending.has(d.date));
  const kept = new Set(keep.map(d => d.date));
  return [...keep, ...remote.filter(d => !kept.has(d.date))];
}

export const stepsToRow = (day, userId) => ({ user_id: userId, log_date: day.date, steps: day.steps });
export const rowToSteps = row => normalizeStepDay({ date: row.log_date, steps: row.steps });

// Abre a app Prumo para Android com o código. Com o nome do pacote, nenhuma outra app o apanha.
export const appLink = code =>
  `intent://ligar?code=${encodeURIComponent(code)}#Intent;scheme=prumo;package=pt.prumo.app;end`;
