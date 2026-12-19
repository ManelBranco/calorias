// waterState.js
// Estado da água: aplica-se primeiro localmente e vai para a fila da conta (se houver).

import { state, mutate, syncUserId } from "../state.js";
import { syncWaterUpsert, getPendingKeys } from "../supabase/dataService.js";
import { mergeCollection } from "../sync/merge.js";
import { normalizeWaterDay, glassesOn, rowToWater } from "./waterModel.js";

// Soma (ou tira) copos a um dia. Devolve quantos ficaram.
export function addGlasses(date, delta) {
  const current = glassesOn(state.water, date);
  const day = normalizeWaterDay({ date, glasses: current + delta });
  if (!day || day.glasses === current) return current;
  mutate(s => ({ ...s, water: [...s.water.filter(d => d.date !== date), day] }));
  const userId = syncUserId();
  if (userId) syncWaterUpsert(day, userId);
  return day.glasses;
}

// Chamada por mergeRemoteState com o mesmo ownerIsNull. Regras em sync/merge.js.
export function mergeRemoteWater(remote, userId, ownerIsNull) {
  const { merged, toUpload } = mergeCollection({
    remote: (Array.isArray(remote.waterDays) ? remote.waterDays : []).map(rowToWater).filter(Boolean),
    local: state.water, ownerIsNull, key: "date",
    pendingIds: getPendingKeys(userId, "water_days", "log_date"),
  });
  toUpload.forEach(d => syncWaterUpsert(d, userId));
  return merged;
}
