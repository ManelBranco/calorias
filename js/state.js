import { debounce, readJSON, writeJSON } from "./storage.js";
import { todayLocal } from "./utils.js";
import {
  syncItemUpsert,
  syncItemDelete,
  syncWeightUpsert,
  syncProfileUpsert,
  getPendingKeys,
} from "./supabase/dataService.js";
import { rowToProfile } from "./supabase/mappers.js";

export const ACTIVITY_LEVELS = {
  sedentary: { label: "Sedentário", description: "Pouco ou nenhum exercício", multiplier: 1.2 },
  light: { label: "Ligeiramente ativo", description: "Exercício leve 1–3 dias/semana", multiplier: 1.375 },
  moderate: { label: "Moderadamente ativo", description: "Exercício moderado 3–5 dias/semana", multiplier: 1.55 },
  very: { label: "Muito ativo", description: "Exercício intenso 6–7 dias/semana", multiplier: 1.725 },
  athlete: { label: "Atleta", description: "Treino físico muito exigente", multiplier: 1.9 },
};

export const GOALS = {
  maintain: { label: "Manter peso", macroLabel: "Manutenção", description: "Calorias de manutenção", adjustment: 0 },
  cutting: { label: "Perder gordura", macroLabel: "Cutting", description: "Défice moderado", adjustment: -500 },
  bulking: { label: "Ganhar massa", macroLabel: "Bulking", description: "Superavit controlado", adjustment: 500 },
};

export const MACRO_PLANS = {
  moderate: { label: "Hidratos moderados", shortLabel: "Moderado", ratioLabel: "30/35/35", ratios: { protein: 30, fat: 35, carbs: 35 } },
  lower: { label: "Baixo em hidratos", shortLabel: "Baixo carb", ratioLabel: "40/40/20", ratios: { protein: 40, fat: 40, carbs: 20 } },
  higher: { label: "Alto em hidratos", shortLabel: "Alto carb", ratioLabel: "30/20/50", ratios: { protein: 30, fat: 20, carbs: 50 } },
};

export const MEALS = {
  breakfast: "Pequeno-almoço",
  lunch: "Almoço",
  dinner: "Jantar",
  snacks: "Snacks",
};

// Valores aceites para o perfil; fora disto o campo é ignorado.
export const PROFILE_LIMITS = {
  age: { min: 10, max: 120 },
  weight: { min: 20, max: 400 },
  height: { min: 80, max: 250 },
};

const DEFAULT_PROFILE = { gender: "male", age: 30, weight: 78, height: 178, activity: "moderate", goal: "maintain", macroPlan: "moderate" };
const STORAGE_KEY = "calorias-orcamento-state-v2";

function emptyState(theme) {
  return {
    profile: { ...DEFAULT_PROFILE },
    items: [],
    weightHistory: [],
    favorites: [],
    history: [], // últimos alimentos adicionados (atalhos no modal)
    currentDate: todayLocal(),
    theme,
    // Conta Supabase a que estes dados locais pertencem (null = nunca sincronizados).
    ownerId: null,
  };
}

export let state = emptyState("light");

const listeners = [];
export function onChange(listener) {
  listeners.push(listener);
}
function notify() {
  listeners.forEach(listener => listener(state));
}

// Quando há sessão, currentUserId guarda o id Supabase. Mesmo sem sessão,
// se os dados locais já pertencem a uma conta (ownerId), as alterações vão
// para a fila dessa conta e são enviadas quando ela voltar a entrar.
let currentUserId = null;
export function setUserId(userId) {
  currentUserId = userId;
}
export function getUserId() {
  return currentUserId;
}
function syncUserId() {
  return currentUserId ?? state.ownerId;
}

const persistDebounced = debounce(() => writeJSON(STORAGE_KEY, state), 300);
// Grava já, sem esperar pelo debounce (ao fechar a app ou antes de recarregar).
export function persistNow() {
  writeJSON(STORAGE_KEY, state);
}
function commit(nextState) {
  state = nextState;
  persistDebounced();
  notify();
}

export const createId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

// Converte qualquer valor para um número finito; devolve o fallback (0) para undefined, "", texto inválido ou NaN.
export function toSafeNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function isValidProfileValue(key, value) {
  const limits = PROFILE_LIMITS[key];
  return !limits || (Number.isFinite(value) && value >= limits.min && value <= limits.max);
}

function validateProfile(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const numberField = key => {
    const value = toSafeNumber(p[key], DEFAULT_PROFILE[key]);
    return isValidProfileValue(key, value) ? value : DEFAULT_PROFILE[key];
  };
  return {
    gender: p.gender === "female" ? "female" : "male",
    age: numberField("age"),
    weight: numberField("weight"),
    height: numberField("height"),
    activity: ACTIVITY_LEVELS[p.activity] ? p.activity : DEFAULT_PROFILE.activity,
    goal: GOALS[p.goal] ? p.goal : DEFAULT_PROFILE.goal,
    macroPlan: MACRO_PLANS[p.macroPlan] ? p.macroPlan : DEFAULT_PROFILE.macroPlan,
  };
}

function validateWeightHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(entry => entry && typeof entry.date === "string" && Number.isFinite(Number(entry.weight)))
    .map(entry => ({ date: entry.date.slice(0, 10), weight: Number(entry.weight) }));
}

const sortByDate = list => [...list].sort((a, b) => a.date.localeCompare(b.date));

export function normalizeItem(item) {
  const source = item && typeof item === "object" ? item : {};
  return {
    id: source.id || createId(),
    name: typeof source.name === "string" && source.name.trim() ? source.name.trim() : "Alimento",
    calories: toSafeNumber(source.calories),
    protein: toSafeNumber(source.protein),
    fat: toSafeNumber(source.fat),
    carbs: toSafeNumber(source.carbs),
    price: toSafeNumber(source.price),
    quantity: toSafeNumber(source.quantity),
    packageQuantity: toSafeNumber(source.packageQuantity),
    packagePrice: toSafeNumber(source.packagePrice),
    barcode: typeof source.barcode === "string" ? source.barcode : "",
    // Sempre "YYYY-MM-DD" (data local do consumo).
    date: typeof source.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(source.date) ? source.date.slice(0, 10) : todayLocal(),
    meal: source.meal && MEALS[source.meal] ? source.meal : "snacks",
  };
}

export function loadState() {
  const fallbackTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const saved = readJSON(STORAGE_KEY);
  if (!saved || typeof saved !== "object") {
    state = emptyState(fallbackTheme);
    return;
  }
  state = {
    profile: validateProfile(saved.profile),
    items: Array.isArray(saved.items) ? saved.items.map(normalizeItem) : [],
    weightHistory: validateWeightHistory(saved.weightHistory),
    favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
    history: Array.isArray(saved.history) ? saved.history : [],
    // Ao abrir a app começa sempre em "hoje", nunca no último dia visto.
    currentDate: todayLocal(),
    theme: saved.theme === "dark" || saved.theme === "light" ? saved.theme : fallbackTheme,
    ownerId: typeof saved.ownerId === "string" ? saved.ownerId : null,
  };
}

// Apaga os dados locais (usado no logout e ao trocar de conta). Mantém o tema.
export function resetLocalData() {
  commit(emptyState(state.theme));
  persistNow();
}

// Guarda apenas o "molde" do alimento (sem id/data) no topo do histórico, máx. 30.
function addToHistory(item) {
  const template = {
    name: item.name, calories: item.calories, protein: item.protein,
    fat: item.fat, carbs: item.carbs, price: item.price, quantity: item.quantity,
    packageQuantity: item.packageQuantity, packagePrice: item.packagePrice,
    barcode: item.barcode,
  };
  const filtered = state.history.filter(h => h.name !== template.name);
  return [template, ...filtered].slice(0, 30);
}

const syncProfileDebounced = debounce((profile, userId) => syncProfileUpsert(profile, userId), 600);

export function setProfileField(key, value) {
  const nextProfile = { ...state.profile, [key]: value };
  commit({ ...state, profile: nextProfile });
  const userId = syncUserId();
  if (userId) syncProfileDebounced(nextProfile, userId);
}

export function resetProfile() {
  const profile = { ...DEFAULT_PROFILE };
  commit({ ...state, profile });
  const userId = syncUserId();
  if (userId) syncProfileDebounced(profile, userId);
}

export function setTheme(theme) {
  commit({ ...state, theme });
}

export function addItem(itemData) {
  // O alimento vai sempre para o dia que está aberto no diário.
  const newItem = normalizeItem({ ...itemData, date: state.currentDate });
  commit({ ...state, items: [...state.items, newItem], history: addToHistory(newItem) });
  const userId = syncUserId();
  if (userId) syncItemUpsert(newItem, userId);
}

export function updateItem(id, itemData) {
  const updated = normalizeItem({ ...itemData, id });
  commit({ ...state, items: state.items.map(i => (i.id === id ? updated : i)) });
  const userId = syncUserId();
  if (userId) syncItemUpsert(updated, userId);
}

export function removeItem(id) {
  const removed = state.items.find(i => i.id === id);
  commit({ ...state, items: state.items.filter(i => i.id !== id) });
  const userId = syncUserId();
  if (userId && removed) syncItemDelete(id, userId);
  return removed;
}

// Remove todos os alimentos de um dia de uma só vez. Devolve-os para permitir "Anular".
export function removeItemsForDate(date) {
  const removed = state.items.filter(i => i.date === date);
  if (removed.length === 0) return removed;
  commit({ ...state, items: state.items.filter(i => i.date !== date) });
  const userId = syncUserId();
  if (userId) removed.forEach(i => syncItemDelete(i.id, userId));
  return removed;
}

// Volta a pôr itens removidos (com o mesmo id e data).
export function restoreItems(items) {
  const existing = new Set(state.items.map(i => i.id));
  const toRestore = items.filter(i => !existing.has(i.id)).map(normalizeItem);
  if (toRestore.length === 0) return;
  commit({ ...state, items: [...state.items, ...toRestore] });
  const userId = syncUserId();
  if (userId) toRestore.forEach(i => syncItemUpsert(i, userId));
}

export function addWeightEntry(entry) {
  const filtered = state.weightHistory.filter(e => e.date !== entry.date);
  commit({ ...state, weightHistory: sortByDate([...filtered, entry]) });
  const userId = syncUserId();
  if (userId) syncWeightUpsert(entry, userId);
}

export function setCurrentDate(dateString) {
  commit({ ...state, currentDate: dateString });
}

export function toggleFavorite(foodTemplate) {
  const isFavorite = state.favorites.some(f => f.name === foodTemplate.name);
  const nextFavorites = isFavorite
    ? state.favorites.filter(f => f.name !== foodTemplate.name)
    : [...state.favorites, foodTemplate];
  commit({ ...state, favorites: nextFavorites });
}

function mapRemoteItem(row) {
  return normalizeItem({
    id: row.id,
    name: row.name,
    calories: row.calories,
    protein: row.protein,
    fat: row.fat,
    carbs: row.carbs,
    price: row.price,
    quantity: row.quantity,
    packageQuantity: row.package_quantity,
    packagePrice: row.package_price,
    barcode: row.barcode,
    date: row.consumed_date,
    meal: row.meal,
  });
}

// Chamada uma vez, logo a seguir ao login, com o resultado de fetchRemoteState().
// - Dados locais que nunca foram sincronizados (ownerId null, ex.: modo sem
//   conta): tudo o que não existe na cloud é enviado para lá.
// - Dados locais desta conta: o servidor manda, exceto nos registos com
//   alterações ainda na fila (a versão local é a mais recente). Um item que
//   desapareceu da cloud sem estar na fila foi apagado noutro dispositivo.
// Dados de outra conta são apagados antes (ver main.js), por isso aqui
// ownerId é sempre null ou userId.
export function mergeRemoteState(remote, userId) {
  const remoteItems = Array.isArray(remote.items) ? remote.items.map(mapRemoteItem) : [];
  const remoteWeights = validateWeightHistory(
    (remote.weightHistory || []).map(w => ({ date: w.log_date, weight: w.weight }))
  );

  let items, weightHistory, profile;

  if (state.ownerId === null) {
    const remoteIds = new Set(remoteItems.map(i => i.id));
    const localOnlyItems = state.items.filter(i => !remoteIds.has(i.id));
    const remoteDates = new Set(remoteWeights.map(w => w.date));
    const localOnlyWeights = state.weightHistory.filter(w => !remoteDates.has(w.date));

    items = [...remoteItems, ...localOnlyItems];
    weightHistory = [...remoteWeights, ...localOnlyWeights];
    profile = remote.profile ? validateProfile(rowToProfile(remote.profile)) : state.profile;

    localOnlyItems.forEach(i => syncItemUpsert(i, userId));
    localOnlyWeights.forEach(w => syncWeightUpsert(w, userId));
    if (!remote.profile) syncProfileUpsert(profile, userId);
  } else {
    const pendingItemIds = getPendingKeys(userId, "items", "id");
    const pendingDates = getPendingKeys(userId, "weight_history", "log_date");
    const profilePending = getPendingKeys(userId, "profiles", "id").size > 0;

    items = [
      ...remoteItems.filter(i => !pendingItemIds.has(i.id)),
      ...state.items.filter(i => pendingItemIds.has(i.id)),
    ];
    weightHistory = [
      ...remoteWeights.filter(w => !pendingDates.has(w.date)),
      ...state.weightHistory.filter(w => pendingDates.has(w.date)),
    ];
    profile = profilePending || !remote.profile ? state.profile : validateProfile(rowToProfile(remote.profile));
  }

  commit({ ...state, items, weightHistory: sortByDate(weightHistory), profile, ownerId: userId });
}
