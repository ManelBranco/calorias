// waterModel.js
// Copos de água por dia. Puro (sem DOM nem estado), testável com node --test.

export const WATER_GOAL = 8;   // copos por dia
export const GLASS_LITERS = 0.25;
export const MAX_GLASSES = 20; // igual ao limite da tabela water_days

export function normalizeWaterDay(raw) {
  if (!raw || typeof raw !== "object") return null;
  const date = typeof raw.date === "string" ? raw.date.slice(0, 10) : "";
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return null;
  const n = Number(raw.glasses);
  if (!Number.isFinite(n)) return null;
  return { date, glasses: Math.min(MAX_GLASSES, Math.max(0, Math.round(n))) };
}

// Um registo por dia (o último ganha).
export function validateWater(raw) {
  const byDate = new Map((Array.isArray(raw) ? raw : []).map(normalizeWaterDay).filter(Boolean).map(d => [d.date, d]));
  return [...byDate.values()];
}

export const glassesOn = (water, date) => water.find(d => d.date === date)?.glasses ?? 0;

export const waterToRow = (day, userId) => ({ user_id: userId, log_date: day.date, glasses: day.glasses });
export const rowToWater = row => normalizeWaterDay({ date: row.log_date, glasses: row.glasses });
