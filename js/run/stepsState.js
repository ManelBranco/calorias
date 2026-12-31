// stepsState.js
// Estado dos passos: aplica-se primeiro localmente e vai para a fila da conta (se houver).
// Os passos que o telemóvel manda chegam pela conta, por isso vão-se buscar ao abrir a app.

import { state, mutate, syncUserId } from "../state.js";
import { syncStepsUpsert, getPendingKeys, fetchRecentSteps, isSyncSessionArmed } from "../supabase/dataService.js";
import { mergeCollection } from "../sync/merge.js";
import { addDays, todayLocal } from "../utils.js";
import { normalizeStepDay, rowToSteps, mergeRecent } from "./stepsModel.js";

const REFRESH_DAYS = 31; // o mesmo que a função send_steps aceita para trás
const REFRESH_MS = 30_000;

export function setSteps(date, steps) {
  const day = normalizeStepDay({ date, steps });
  if (!day) return;
  mutate(s => ({ ...s, steps: [...s.steps.filter(d => d.date !== date), day] }));
  const userId = syncUserId();
  if (userId) syncStepsUpsert(day, userId);
}

const pending = userId => getPendingKeys(userId, "step_days", "log_date");

let last = 0;
export async function refreshSteps({ force = false } = {}) {
  const userId = syncUserId();
  if (!userId || !isSyncSessionArmed(userId) || !navigator.onLine) return;
  if (!force && Date.now() - last < REFRESH_MS) return;
  last = Date.now();
  const before = state.steps;
  const from = addDays(todayLocal(), -REFRESH_DAYS);
  // O que estava por enviar antes do pedido também conta: a resposta pode já vir atrasada.
  const waiting = pending(userId);
  const rows = await fetchRecentSteps(userId, from);
  // Sem resposta, com outra conta ou com passos escritos entretanto: fica para a próxima.
  if (!rows || syncUserId() !== userId || state.steps !== before) return;
  const sorted = list => JSON.stringify([...list].sort((a, b) => a.date.localeCompare(b.date)));
  const steps = mergeRecent(before, rows.map(rowToSteps).filter(Boolean), from, new Set([...waiting, ...pending(userId)]));
  if (sorted(steps) !== sorted(before)) mutate(s => ({ ...s, steps }));
}

// Chamada por mergeRemoteState com o mesmo ownerIsNull. Regras em sync/merge.js.
export function mergeRemoteSteps(remote, userId, ownerIsNull) {
  const { merged, toUpload } = mergeCollection({
    remote: (Array.isArray(remote.stepDays) ? remote.stepDays : []).map(rowToSteps).filter(Boolean),
    local: state.steps, ownerIsNull, key: "date", pendingIds: pending(userId),
  });
  toUpload.forEach(d => syncStepsUpsert(d, userId));
  return merged;
}
