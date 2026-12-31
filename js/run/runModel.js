// runModel.js
// Planos e corridas: validação e conversão para as linhas do Supabase.
// Puro (sem DOM nem estado), testável com node --test.
// Os limites são iguais aos da tabela: uma linha recusada pelo servidor perdia-se.

export const KM = { min: 0.1, max: 100 };
export const PLAN_KM = { min: 1, max: 42.2 };
export const PLAN_MIN = { min: 3, max: 600 };
export const PACE = { min: 150, max: 1800 }; // segundos por km
export const HR = { min: 40, max: 230 };
export const PER_WEEK = [2, 3, 4];

const EFFORTS = ["easy", "right", "hard"];
// stitch: dor de burro; sore: músculos doridos; bit e pain: dor num sítio certo.
const PAINS = ["none", "stitch", "sore", "bit", "pain"];
const SOURCES = ["manual", "captura", "gps"];
const STATUSES = ["active", "done", "stopped"];

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function asDate(v) {
  const s = typeof v === "string" ? v.slice(0, 10) : "";
  if (!DATE_RE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).getDate() === d ? s : null;
}
const asStamp = v => {
  const d = new Date(v ?? NaN);
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
};
// Arredonda a 2 casas; fora dos limites devolve null.
function within(v, { min, max }, digits = 2) {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v) * 10 ** digits) / 10 ** digits;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function normalizePlan(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const goalKm = within(raw.goalKm, PLAN_KM);
  const nowKm = within(raw.nowKm, PLAN_KM);
  const nowMin = within(raw.nowMin, PLAN_MIN);
  const startDate = asDate(raw.startDate);
  const perWeek = Number(raw.perWeek);
  if (goalKm === null || nowKm === null || nowMin === null || !startDate || !PER_WEEK.includes(perWeek)) return null;
  const targetMin = within(raw.targetMin, PLAN_MIN);
  if (raw.targetMin && targetMin === null) return null;
  return {
    id: String(raw.id), goalKm, targetMin, nowKm, nowMin,
    // Só os ritmos: muda quando a pessoa aceita e nunca mexe nas semanas.
    paceMin: within(raw.paceMin, PLAN_MIN),
    perWeek, startDate,
    status: STATUSES.includes(raw.status) ? raw.status : "active",
    endedOn: asDate(raw.endedOn),
    createdAt: asStamp(raw.createdAt),
  };
}

export function normalizeRun(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const date = asDate(raw.date);
  const km = within(raw.km, KM);
  const secs = within(raw.secs, { min: 15, max: 86400 }, 0);
  if (!date || km === null || secs === null) return null;
  const pace = secs / km;
  if (pace < PACE.min || pace > PACE.max) return null;
  return {
    id: String(raw.id), planId: raw.planId ? String(raw.planId) : null, date, km, secs,
    hr: within(raw.hr, HR, 0),
    walk: raw.walk === true,
    effort: EFFORTS.includes(raw.effort) ? raw.effort : "right",
    pain: PAINS.includes(raw.pain) ? raw.pain : "none",
    source: SOURCES.includes(raw.source) ? raw.source : "manual",
    createdAt: asStamp(raw.createdAt),
  };
}

export const planToRow = (p, userId) => ({
  id: p.id, user_id: userId, goal_km: p.goalKm, target_min: p.targetMin, now_km: p.nowKm, now_min: p.nowMin,
  pace_min: p.paceMin, per_week: p.perWeek, start_date: p.startDate, status: p.status, ended_on: p.endedOn, created_at: p.createdAt,
});
export const rowToPlan = r => normalizePlan({
  id: r.id, goalKm: r.goal_km, targetMin: r.target_min, nowKm: r.now_km, nowMin: r.now_min, paceMin: r.pace_min,
  perWeek: r.per_week, startDate: r.start_date, status: r.status, endedOn: r.ended_on, createdAt: r.created_at,
});
export const runToRow = (r, userId) => ({
  id: r.id, user_id: userId, plan_id: r.planId, run_date: r.date, km: r.km, secs: r.secs, hr: r.hr, walk: r.walk,
  effort: r.effort, pain: r.pain, source: r.source, created_at: r.createdAt,
});
export const rowToRun = r => normalizeRun({
  id: r.id, planId: r.plan_id, date: r.run_date, km: r.km, secs: r.secs, hr: r.hr, walk: r.walk,
  effort: r.effort, pain: r.pain, source: r.source, createdAt: r.created_at,
});

export const byDate = (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);

// Dois aparelhos podem ter criado um plano sem ligação: vale sempre o mais recente.
export const activePlan = plans => plans.filter(p => p.status === "active")
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0] ?? null;

// Dias de ginásio, de segunda a domingo: n (nada), g (ginásio), l (pernas).
export const NO_GYM = "nnnnnnn";
export const normalizeGymDays = v => (typeof v === "string" && /^[ngl]{7}$/.test(v) ? v : NO_GYM);
