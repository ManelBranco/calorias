// timetable.js
// Horário escolar: pede os eventos à Função Edge `horario` e guarda uma cópia
// local. O link do horário é um segredo: só passa daqui para a RPC
// set_timetable_url; nunca é registado, guardado nem mostrado de volta.

import { supabase } from "../supabase/supabaseClient.js";
import { state, syncUserId } from "../state.js";
import { setTimetableCache, setHasTimetable } from "./agendaState.js";

import { normalizeFeedUrl, isPublicFeedUrl } from "./feedUrl.js";

export { normalizeFeedUrl, isPublicFeedUrl };
export const FRESH_MS = 60 * 60 * 1000;

export function isValidTimetableUrl(url) {
  return isPublicFeedUrl(url);
}

// Estado HTTP de uma resposta de erro da função (0 se não houve resposta).
function errorStatus(error) {
  return error?.context?.status ?? 0;
}

// Cada pedido guarda o número de geração e a conta de quando começou; só escreve
// a cache se nenhum deles mudou (pedido mais recente, remoção do link, mudança
// de conta ou sessão terminada). Pedidos sem força partilham o que está a decorrer.
let generation = 0;
let inflight = null;

export function invalidateTimetableRequests() {
  generation++;
  inflight = null;
  lastResult = null;
}

// Último resultado de um pedido que chegou ao fim ("updated", "no_timetable",
// "offline" ou "error"), para a Agenda avisar que mostra uma cópia antiga.
let lastResult = null;
const resultListeners = [];
export function getLastTimetableResult() {
  return lastResult;
}
export function onTimetableResult(listener) {
  resultListeners.push(listener);
}

async function fetchTimetable(userId, myGeneration) {
  try {
    const { data, error } = await supabase.functions.invoke("horario");
    if (myGeneration !== generation || syncUserId() !== userId) return "cached";
    if (error) {
      // Demasiados pedidos seguidos: mantém o horário guardado.
      if (errorStatus(error) === 429) return "rate_limited";
      if (errorStatus(error) === 404) {
        // Sem link guardado no servidor: a cópia local deixa de valer.
        setHasTimetable(false);
        setTimetableCache({ events: [], fetchedAt: null });
        return "no_timetable";
      }
      return navigator.onLine === false ? "offline" : "error";
    }
    if (!data || !Array.isArray(data.events)) return "error";
    setTimetableCache({ events: data.events, fetchedAt: data.fetchedAt });
    return "updated";
  } catch {
    if (myGeneration !== generation || syncUserId() !== userId) return "cached";
    return navigator.onLine === false ? "offline" : "error";
  }
}

// "updated" | "rate_limited" | "cached" (cache recente, nada feito ou pedido ultrapassado) | "no_timetable" | "offline" | "error"
export function refreshTimetable({ force = false } = {}) {
  const userId = syncUserId();
  if (!userId) return Promise.resolve("cached");
  const { fetchedAt } = state.agenda.timetable;
  if (!force && fetchedAt && Date.now() - new Date(fetchedAt).getTime() < FRESH_MS) return Promise.resolve("cached");
  if (!force && inflight) return inflight;
  const request = fetchTimetable(userId, ++generation).then(result => {
    if (result !== "cached") {
      lastResult = result;
      resultListeners.forEach(listener => listener(result));
    }
    return result;
  }).finally(() => {
    if (inflight === request) inflight = null;
  });
  inflight = request;
  return request;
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

// Devolve o resultado da atualização forçada ("updated", "error", ...).
export async function saveTimetableUrl(url) {
  const clean = normalizeFeedUrl(url);
  if (!clean) throw new Error("invalid_url");
  const { error } = await supabase.rpc("set_timetable_url", { p_url: clean });
  if (error) throw new Error("save_failed");
  setHasTimetable(true);
  return refreshTimetable({ force: true });
}

export async function removeTimetableUrl() {
  const { error } = await supabase.rpc("set_timetable_url", { p_url: null });
  if (error) throw new Error("remove_failed");
  invalidateTimetableRequests();
  setHasTimetable(false);
  setTimetableCache({ events: [], fetchedAt: null });
}
