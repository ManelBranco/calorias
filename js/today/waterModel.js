// waterModel.js
// Copos de água por dia. Puro (sem DOM nem estado), testável com node --test.

export const MAX_GLASSES = 60; // igual ao limite da tabela water_days
export const GLASS_ML = { min: 50, max: 1000, fallback: 250 };

export function normalizeWaterDay(raw) {
  if (!raw || typeof raw !== "object") return null;
  const date = typeof raw.date === "string" ? raw.date.slice(0, 10) : "";
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return null;
  const n = Number(raw.glasses);
  if (!Number.isFinite(n)) return null;
  const ml = Number(raw.ml);
  return {
    date, glasses: Math.min(MAX_GLASSES, Math.max(0, Math.round(n))),
    ml: Number.isInteger(ml) && ml >= GLASS_ML.min && ml <= GLASS_ML.max ? ml : GLASS_ML.fallback,
  };
}

// Um registo por dia (o último ganha).
export function validateWater(raw) {
  const byDate = new Map((Array.isArray(raw) ? raw : []).map(normalizeWaterDay).filter(Boolean).map(d => [d.date, d]));
  return [...byDate.values()];
}

export const glassesOn = (water, date) => water.find(d => d.date === date)?.glasses ?? 0;

export const waterToRow = (day, userId) => ({ user_id: userId, log_date: day.date, glasses: day.glasses, glass_ml: day.ml });
export const rowToWater = row => normalizeWaterDay({ date: row.log_date, glasses: row.glasses, ml: row.glass_ml });
