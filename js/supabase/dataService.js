// dataService.js
// Camada de sincronização com o Supabase. Mantém a app 100% utilizável
// offline: cada mutação aplica-se primeiro localmente (otimista) e é
// colocada numa fila ("outbox") que é enviada quando há ligação.

import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabaseClient.js";
import { readJSON, writeJSON } from "../storage.js";
import { profileToRow, entryToRow, listToRow, listItemToRow, settingsToRow } from "./mappers.js";
import { waterToRow } from "../today/waterModel.js";
import { stepsToRow } from "../run/stepsModel.js";
import { habitToRow, checkToRow } from "../today/streakModel.js";
import { addDays, todayLocal } from "../utils.js";
import { carToRow, refuelToRow, expenseToRow } from "../car/carModel.js";
import { transactionToRow, budgetToRow, goalToRow } from "../money/moneyModel.js";
import { planToRow, runToRow } from "../run/runModel.js";
import { workoutToRow, logToRow, measureToRow, prefsToRow } from "../gym/gymModel.js";
import { remapQueue } from "../sync/outbox.js";

const OUTBOX_KEY = "calorias-orcamento-outbox-v1";
const FLUSH_DELAY_MS = 2000;
// As marcas dos hábitos fazem o resumo de cada mês do ano.
export const CHECK_HISTORY_DAYS = 400;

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

// Conta com envio armado. É armada pelo main.connectToSupabase só depois de o
// merge do login terminar: enviar antes podia perder itens novos ou duplicar
// listas. Só as mutações desta conta são enviadas (sem sessão, um envio seria
// rejeitado pelo RLS e a mutação descartada).
let sessionUserId = null;
export function setSyncSession(userId) {
  sessionUserId = userId || null;
  if (!sessionUserId) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
export function isSyncSessionArmed(userId) {
  return !!userId && userId === sessionUserId;
}

// Envio automático ~2 s depois da última alteração (várias seguidas vão juntas).
let flushTimer = null;
function scheduleFlush(userId) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushOutbox(userId);
  }, FLUSH_DELAY_MS);
}

// Cada mutação guarda o userId a que pertence, para nunca ser enviada
// em nome de outra conta que entre depois no mesmo browser.
function enqueueMutation(userId, table, operation, payload) {
  const queue = readOutbox();
  queue.push({ id: crypto.randomUUID(), userId, table, operation, payload, queuedAt: Date.now() });
  writeOutbox(queue);
  if (userId && userId === sessionUserId) scheduleFlush(userId);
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

// Para tabelas com chave composta: as linhas por enviar, inteiras.
export function getPendingRows(userId, table) {
  return readOutbox().filter(m => m.userId === userId && m.table === table).map(m => m.payload);
}

// Depois do reconcileDefaultLists (login): regra em sync/outbox.js.
export function remapOutboxLists(userId, remap, dropped) {
  writeOutbox(remapQueue(readOutbox(), userId, remap, dropped));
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
  cars: "id",
  car_refuels: "id",
  car_expenses: "id",
  money_transactions: "id",
  money_budgets: "user_id,category",
  money_goals: "id",
  water_days: "user_id,log_date",
  step_days: "user_id,log_date",
  habits: "id",
  habit_checks: "habit_id,log_date",
  streak_days: "user_id,log_date",
  run_plans: "id",
  runs: "id",
  gym_workouts: "id",
  gym_logs: "id",
  body_measures: "id",
  gym_prefs: "user_id",
};

// Coluna que identifica a linha a apagar (por omissão, id). Os orçamentos não
// têm id: a chave é (user_id, category) e o RLS limita o delete ao utilizador.
const DELETE_KEY = { money_budgets: "category" };

async function applyMutation(mutation) {
  const { table, operation, payload } = mutation;
  if (operation === "upsert") {
    const { error } = await supabase.from(table).upsert(payload, { onConflict: UPSERT_CONFLICT[table] });
    if (error) throw error;
  } else if (operation === "delete") {
    const keyColumn = DELETE_KEY[table] || "id";
    const { error } = await supabase.from(table).delete().eq(keyColumn, payload[keyColumn]);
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

async function sendQueue(userId) {
  // Mutações de outras contas nunca podem ser enviadas com esta sessão.
  const queue = readOutbox().filter(m => m.userId === userId);
  let sent = 0;
  for (const mutation of queue) {
    try {
      await applyMutation(mutation);
    } catch (err) {
      if (isTransientError(err)) break; // Para aqui e mantém a ordem para a próxima tentativa.
      console.warn("Mutação rejeitada pelo Supabase e descartada:", mutation.table, mutation.operation, err?.code || err?.message);
    }
    sent++;
  }
  // Relê a fila: podem ter entrado mutações novas enquanto enviávamos.
  const done = new Set(queue.slice(0, sent).map(m => m.id));
  writeOutbox(readOutbox().filter(m => m.userId === userId && !done.has(m.id)));
}

// Um envio de cada vez. Um pedido que chega durante um envio fica marcado e
// corre logo a seguir (as mutações novas não ficam à espera do próximo evento);
// quem o pediu (ex.: terminar sessão) espera também por esse segundo envio.
let running = null;
let rerun = null;
let rerunUserId = null;
export function flushOutbox(userId) {
  // Porta única: só envia com a sessão armada para esta conta (ver setSyncSession).
  if (!userId || userId !== sessionUserId || !navigator.onLine) return Promise.resolve();
  if (!running) {
    running = sendQueue(userId).finally(() => { running = null; });
    return running;
  }
  rerunUserId = userId;
  if (!rerun) {
    rerun = running.catch(() => {}).then(() => {
      rerun = null;
      return flushOutbox(rerunUserId);
    });
  }
  return rerun;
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

// Agenda. Só agenda_entries e user_settings têm a coluna updated_at
// (lists e list_items só têm created_at); enviá-la a essas tabelas seria
// rejeitado e a mutação descartada.
export function syncEntryUpsert(entry, userId) {
  enqueueMutation(userId, "agenda_entries", "upsert", { ...entryToRow(entry, userId), updated_at: new Date().toISOString() });
}

export function syncEntryDelete(id, userId) {
  enqueueMutation(userId, "agenda_entries", "delete", { id });
}

export function syncListUpsert(list, userId) {
  enqueueMutation(userId, "lists", "upsert", listToRow(list, userId));
}

// Os itens da lista são apagados em cascata no servidor.
export function syncListDelete(id, userId) {
  enqueueMutation(userId, "lists", "delete", { id });
}

export function syncListItemUpsert(item, userId) {
  enqueueMutation(userId, "list_items", "upsert", listItemToRow(item, userId));
}

export function syncListItemDelete(id, userId) {
  enqueueMutation(userId, "list_items", "delete", { id });
}

export function syncSettingsUpsert(settings, userId) {
  enqueueMutation(userId, "user_settings", "upsert", { ...settingsToRow(settings, userId), updated_at: new Date().toISOString() });
}

// Carro. As três tabelas têm updated_at. Os abastecimentos e despesas caem em
// cascata no servidor quando o carro é apagado.
export function syncCarUpsert(car, userId) {
  enqueueMutation(userId, "cars", "upsert", { ...carToRow(car, userId), updated_at: new Date().toISOString() });
}

export function syncCarDelete(id, userId) {
  enqueueMutation(userId, "cars", "delete", { id });
}

export function syncRefuelUpsert(refuel, userId) {
  enqueueMutation(userId, "car_refuels", "upsert", { ...refuelToRow(refuel, userId), updated_at: new Date().toISOString() });
}

export function syncRefuelDelete(id, userId) {
  enqueueMutation(userId, "car_refuels", "delete", { id });
}

export function syncExpenseUpsert(expense, userId) {
  enqueueMutation(userId, "car_expenses", "upsert", { ...expenseToRow(expense, userId), updated_at: new Date().toISOString() });
}

export function syncExpenseDelete(id, userId) {
  enqueueMutation(userId, "car_expenses", "delete", { id });
}

// Dinheiro. Orçamentos: a chave é a categoria (apagar leva { category }).
export function syncTransactionUpsert(tx, userId) {
  enqueueMutation(userId, "money_transactions", "upsert", { ...transactionToRow(tx, userId), updated_at: new Date().toISOString() });
}

export function syncTransactionDelete(id, userId) {
  enqueueMutation(userId, "money_transactions", "delete", { id });
}

export function syncBudgetUpsert(budget, userId) {
  enqueueMutation(userId, "money_budgets", "upsert", { ...budgetToRow(budget, userId), updated_at: new Date().toISOString() });
}

export function syncBudgetDelete(category, userId) {
  enqueueMutation(userId, "money_budgets", "delete", { category });
}

export function syncGoalUpsert(goal, userId) {
  enqueueMutation(userId, "money_goals", "upsert", { ...goalToRow(goal, userId), updated_at: new Date().toISOString() });
}

export function syncGoalDelete(id, userId) {
  enqueueMutation(userId, "money_goals", "delete", { id });
}

export function syncWaterUpsert(day, userId) {
  enqueueMutation(userId, "water_days", "upsert", { ...waterToRow(day, userId), updated_at: new Date().toISOString() });
}

export function syncStepsUpsert(day, userId) {
  enqueueMutation(userId, "step_days", "upsert", { ...stepsToRow(day, userId), updated_at: new Date().toISOString() });
}

export function syncHabitUpsert(habit, userId) {
  enqueueMutation(userId, "habits", "upsert", { ...habitToRow(habit, userId), updated_at: new Date().toISOString() });
}

export function syncHabitDelete(id, userId) {
  enqueueMutation(userId, "habits", "delete", { id });
}

export function syncCheckUpsert(check, userId) {
  enqueueMutation(userId, "habit_checks", "upsert", { ...checkToRow(check, userId), updated_at: new Date().toISOString() });
}

// Só envia os campos que mudaram: "concluído" num aparelho não apaga o "descanso" de outro.
export function syncStreakDay(date, fields, userId) {
  enqueueMutation(userId, "streak_days", "upsert", { user_id: userId, log_date: date, ...fields, updated_at: new Date().toISOString() });
}

// Corrida. Um plano nunca se apaga: termina.
export function syncPlanUpsert(plan, userId) {
  enqueueMutation(userId, "run_plans", "upsert", { ...planToRow(plan, userId), updated_at: new Date().toISOString() });
}

export function syncRunUpsert(run, userId) {
  enqueueMutation(userId, "runs", "upsert", { ...runToRow(run, userId), updated_at: new Date().toISOString() });
}

export function syncRunDelete(id, userId) {
  enqueueMutation(userId, "runs", "delete", { id });
}

// Ginásio.
const stamped = row => ({ ...row, updated_at: new Date().toISOString() });
export const syncWorkoutUpsert = (w, userId) => enqueueMutation(userId, "gym_workouts", "upsert", stamped(workoutToRow(w, userId)));
export const syncWorkoutDelete = (id, userId) => enqueueMutation(userId, "gym_workouts", "delete", { id });
export const syncLogUpsert = (l, userId) => enqueueMutation(userId, "gym_logs", "upsert", stamped(logToRow(l, userId)));
export const syncLogDelete = (id, userId) => enqueueMutation(userId, "gym_logs", "delete", { id });
export const syncMeasureUpsert = (m, userId) => enqueueMutation(userId, "body_measures", "upsert", stamped(measureToRow(m, userId)));
export const syncGymPrefs = (p, userId) => enqueueMutation(userId, "gym_prefs", "upsert", stamped(prefsToRow(p, userId)));

// Instruções de um exercício: só quando a pessoa o abre. Precisa de conta e de internet.
export async function fetchExerciseSteps(id, lang) {
  if (!sessionUserId) return null;
  const { data, error } = await supabase.from("exercises").select("steps_en, steps_es").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const es = lang === "es" && data.steps_es?.length > 0;
  return { steps: es ? data.steps_es : data.steps_en ?? [], lang: es ? "es" : "en" };
}

// ---------- Passos do telemóvel ----------

// Endereço para onde o telemóvel manda os passos. A chave do endereço é pública; quem identifica a pessoa é o código.
export const STEPS_ADDRESS = `${SUPABASE_URL}/rest/v1/rpc/send_steps?apikey=${SUPABASE_ANON_KEY}`;

async function call(name, args) {
  try {
    const { data, error } = await supabase.rpc(name, args);
    return error ? { ok: false } : { ok: true, data };
  } catch {
    return { ok: false };
  }
}

// O código novo, ou null se falhou.
export async function createStepCode() {
  const { data } = await call("create_step_code", { p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "" });
  return data ?? null;
}
export const deleteStepCode = async () => (await call("delete_step_code")).ok;
// { lastAt } se há código, false se não há, null se não foi possível saber.
export async function stepCodeStatus() {
  const { ok, data } = await call("step_code_status");
  return !ok ? null : data?.length ? { lastAt: data[0].last_at } : false;
}

// As linhas desde esse dia, ou null se não foi possível ler.
export async function fetchRecentSteps(userId, from) {
  try {
    const { data, error } = await supabase.from("step_days").select("log_date, steps").eq("user_id", userId).gte("log_date", from);
    return error ? null : data;
  } catch {
    return null;
  }
}

// ---------- Leitura inicial (usada uma vez no arranque, online) ----------

// O Supabase devolve no máximo 1000 linhas de cada vez: o que pode passar disso vem por páginas.
const PAGE = 1000;
async function fetchAll(build) {
  const data = [];
  for (let from = 0; ; from += PAGE) {
    const page = await build().range(from, from + PAGE - 1);
    if (page.error) return { data: null, error: page.error };
    data.push(...page.data);
    if (page.data.length < PAGE) return { data, error: null };
  }
}

export async function fetchRemoteState(userId) {
  const [items, profile, weightHistory, agendaEntries, lists, listItems, settings, cars, refuels, expenses, moneyTx, moneyBudgets, moneyGoals, waterDays, habits, habitChecks, streakDays, runPlans, runs, gymWorkouts, gymLogs, bodyMeasures, gymPrefs, stepDays] = await Promise.all([
    supabase.from("items").select("*").eq("user_id", userId),
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("weight_history").select("*").eq("user_id", userId),
    fetchAll(() => supabase.from("agenda_entries").select("*").eq("user_id", userId).order("id")),
    supabase.from("lists").select("*").eq("user_id", userId),
    supabase.from("list_items").select("*").eq("user_id", userId),
    supabase.from("user_settings").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("cars").select("*").eq("user_id", userId),
    supabase.from("car_refuels").select("*").eq("user_id", userId),
    supabase.from("car_expenses").select("*").eq("user_id", userId),
    supabase.from("money_transactions").select("*").eq("user_id", userId),
    supabase.from("money_budgets").select("*").eq("user_id", userId),
    supabase.from("money_goals").select("*").eq("user_id", userId),
    supabase.from("water_days").select("log_date, glasses, glass_ml").eq("user_id", userId).order("log_date", { ascending: false }),
    supabase.from("habits").select("id, name, days, position, start_date, end_date, start_time, end_time, event, area").eq("user_id", userId),
    fetchAll(() => supabase.from("habit_checks").select("habit_id, log_date, done, skipped").eq("user_id", userId)
      .gte("log_date", addDays(todayLocal(), -CHECK_HISTORY_DAYS)).order("log_date", { ascending: false }).order("habit_id")),
    supabase.from("streak_days").select("log_date, complete, rest, restored").eq("user_id", userId).order("log_date", { ascending: false }),
    supabase.from("run_plans").select("*").eq("user_id", userId),
    supabase.from("runs").select("*").eq("user_id", userId).order("run_date", { ascending: false }),
    supabase.from("gym_workouts").select("*").eq("user_id", userId),
    fetchAll(() => supabase.from("gym_logs").select("*").eq("user_id", userId).order("id")),
    fetchAll(() => supabase.from("body_measures").select("*").eq("user_id", userId).order("id")),
    supabase.from("gym_prefs").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("step_days").select("log_date, steps").eq("user_id", userId).order("log_date", { ascending: false }),
  ]);
  const error = items.error || profile.error || weightHistory.error
    || agendaEntries.error || lists.error || listItems.error || settings.error
    || cars.error || refuels.error || expenses.error
    || moneyTx.error || moneyBudgets.error || moneyGoals.error || waterDays.error
    || habits.error || habitChecks.error || streakDays.error || runPlans.error || runs.error
    || gymWorkouts.error || gymLogs.error || bodyMeasures.error || gymPrefs.error || stepDays.error;
  if (error) throw error;
  return {
    items: items.data,
    profile: profile.data,
    weightHistory: weightHistory.data,
    agendaEntries: agendaEntries.data,
    lists: lists.data,
    listItems: listItems.data,
    settings: settings.data,
    cars: cars.data,
    refuels: refuels.data,
    expenses: expenses.data,
    moneyTransactions: moneyTx.data,
    moneyBudgets: moneyBudgets.data,
    moneyGoals: moneyGoals.data,
    waterDays: waterDays.data,
    stepDays: stepDays.data,
    habits: habits.data,
    habitChecks: habitChecks.data,
    streakDays: streakDays.data,
    runPlans: runPlans.data,
    runs: runs.data,
    gymWorkouts: gymWorkouts.data,
    gymLogs: gymLogs.data,
    bodyMeasures: bodyMeasures.data,
    gymPrefs: gymPrefs.data,
  };
}
