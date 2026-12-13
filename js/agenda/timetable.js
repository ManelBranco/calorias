// timetable.js
// Horário escolar: pede os eventos à Função Edge `horario` e guarda uma cópia
// local. O link do horário é um segredo: só passa daqui para a RPC
// set_timetable_url; nunca é registado, guardado nem mostrado de volta.

import { supabase } from "../supabase/supabaseClient.js";
import { state, syncUserId } from "../state.js";
import { setTimetableCache, setHasTimetable } from "./agendaState.js";

export const TIMETABLE_PREFIX = "https://inforestudante.ipleiria.pt/";
const FRESH_MS = 60 * 60 * 1000;

export function isValidTimetableUrl(url) {
  return typeof url === "string" && url.trim().startsWith(TIMETABLE_PREFIX) && url.trim().length > TIMETABLE_PREFIX.length;
}

// Estado HTTP de uma resposta de erro da função (0 se não houve resposta).
function errorStatus(error) {
  return error?.context?.status ?? 0;
}

// "updated" | "cached" (cache recente, nada feito) | "no_timetable" | "offline" | "error"
export async function refreshTimetable({ force = false } = {}) {
  if (!syncUserId()) return "cached";
  const { fetchedAt } = state.agenda.timetable;
  if (!force && fetchedAt && Date.now() - new Date(fetchedAt).getTime() < FRESH_MS) return "cached";
  try {
    const { data, error } = await supabase.functions.invoke("horario");
    if (error) {
      const status = errorStatus(error);
      if (status === 404) return "no_timetable";
      if (status === 0 && navigator.onLine === false) return "offline";
      return navigator.onLine === false ? "offline" : "error";
    }
    if (!data || !Array.isArray(data.events)) return "error";
    setTimetableCache({ events: data.events, fetchedAt: data.fetchedAt });
    return "updated";
  } catch {
    return navigator.onLine === false ? "offline" : "error";
  }
}

// true/false, ou null se não foi possível saber (sem rede, sem sessão).
export async function checkHasTimetable() {
  try {
    const { data, error } = await supabase.rpc("has_timetable");
    return error ? null : !!data;
  } catch {
    return null;
  }
}

export async function saveTimetableUrl(url) {
  const clean = String(url ?? "").trim();
  if (!isValidTimetableUrl(clean)) throw new Error("invalid_url");
  const { error } = await supabase.rpc("set_timetable_url", { p_url: clean });
  if (error) throw new Error("save_failed");
  setHasTimetable(true);
  await refreshTimetable({ force: true });
}

export async function removeTimetableUrl() {
  const { error } = await supabase.rpc("set_timetable_url", { p_url: null });
  if (error) throw new Error("remove_failed");
  setHasTimetable(false);
  setTimetableCache({ events: [], fetchedAt: null });
}
