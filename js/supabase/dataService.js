// dataService.js
// Camada de sincronização com o Supabase. Mantém a app 100% utilizável
// offline: cada mutação aplica-se primeiro localmente (otimista) e é
// colocada numa fila ("outbox") que é enviada quando há ligação.

import { supabase } from "./supabaseClient.js";
import { readJSON, writeJSON } from "../storage.js";
import { profileToRow } from "./mappers.js";

const OUTBOX_KEY = "calorias-orcamento-outbox-v1";

function readOutbox() {
  const queue = readJSON(OUTBOX_KEY);
  return Array.isArray(queue) ? queue : [];
}

function writeOutbox(queue) {
  writeJSON(OUTBOX_KEY, queue);
}

export function clearOutbox() {
  writeOutbox([]);
}

// Cada mutação guarda o userId a que pertence, para nunca ser enviada
// em nome de outra conta que entre depois no mesmo browser.
function enqueueMutation(userId, table, operation, payload) {
  const queue = readOutbox();
  queue.push({ id: crypto.randomUUID(), userId, table, operation, payload, queuedAt: Date.now() });
  writeOutbox(queue);
}

export function hasPendingMutations(userId) {
  return readOutbox().some(m => m.userId === userId);
}

// Chaves (ex.: id do item, data do peso) com alterações ainda por enviar.
export function getPendingKeys(userId, table, keyField) {
  return new Set(
    readOutbox().filter(m => m.userId === userId && m.table === table).map(m => m.payload[keyField])
  );
}

// Coluna(s) de conflito de cada tabela. Indexado por tabela (e não guardado
// na mutação) para também servir mutações antigas que já estão na fila.
export const UPSERT_CONFLICT = {
  items: "id",
  profiles: "id",
  weight_history: "user_id,log_date",
  user_settings: "user_id",
  agenda_entries: "id",
  lists: "id",
  list_items: "id",
};

async function applyMutation(mutation) {
  const { table, operation, payload } = mutation;
  if (operation === "upsert") {
    const { error } = await supabase.from(table).upsert(payload, { onConflict: UPSERT_CONFLICT[table] });
    if (error) throw error;
  } else if (operation === "delete") {
    const { error } = await supabase.from(table).delete().eq("id", payload.id);
    if (error) throw error;
  }
}

// Erros sem código (falha de rede) ou de sessão expirada (PGRST3xx) são
// temporários: vale a pena tentar outra vez. Os restantes (RLS, constraint,
// coluna inexistente…) nunca vão passar, por isso a mutação é descartada
// para não bloquear a fila para sempre.
function isTransientError(error) {
  const code = String(error?.code || "");
  return code === "" || code.startsWith("PGRST3");
}

let isFlushing = false;
export async function flushOutbox(userId) {
  if (!userId || isFlushing || !navigator.onLine) return;
  isFlushing = true;
  try {
    // Mutações de outras contas nunca podem ser enviadas com esta sessão.
    const queue = readOutbox().filter(m => m.userId === userId);
    let sent = 0;
    for (const mutation of queue) {
      try {
        await applyMutation(mutation);
      } catch (err) {
        if (isTransientError(err)) break; // Para aqui e mantém a ordem para a próxima tentativa.
        console.warn("Mutação rejeitada pelo Supabase e descartada:", mutation, err);
      }
      sent++;
    }
    // Relê a fila: podem ter entrado mutações novas enquanto enviávamos.
    const done = new Set(queue.slice(0, sent).map(m => m.id));
    writeOutbox(readOutbox().filter(m => m.userId === userId && !done.has(m.id)));
  } finally {
    isFlushing = false;
  }
}

// ---------- Operações de alto nível usadas pelo state.js ----------

export function syncItemUpsert(item, userId) {
  enqueueMutation(userId, "items", "upsert", {
    id: item.id,
    user_id: userId,
    name: item.name,
    calories: item.calories,
    protein: item.protein,
    fat: item.fat,
    carbs: item.carbs,
    price: item.price,
    quantity: item.quantity,
    package_quantity: item.packageQuantity,
    package_price: item.packagePrice,
    barcode: item.barcode,
    meal: item.meal,
    consumed_date: item.date.slice(0, 10),
  });
}

export function syncItemDelete(id, userId) {
  enqueueMutation(userId, "items", "delete", { id });
}

export function syncWeightUpsert(entry, userId) {
  enqueueMutation(userId, "weight_history", "upsert", {
    user_id: userId,
    log_date: entry.date,
    weight: entry.weight,
  });
}

export function syncProfileUpsert(profile, userId) {
  enqueueMutation(userId, "profiles", "upsert", profileToRow(profile, userId));
}

// ---------- Leitura inicial (usada uma vez no arranque, online) ----------

export async function fetchRemoteState(userId) {
  const [items, profile, weightHistory] = await Promise.all([
    supabase.from("items").select("*").eq("user_id", userId),
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("weight_history").select("*").eq("user_id", userId),
  ]);
  const error = items.error || profile.error || weightHistory.error;
  if (error) throw error;
  return { items: items.data, profile: profile.data, weightHistory: weightHistory.data };
}
