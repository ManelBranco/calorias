import { debounce, readJSON, writeJSON } from "./storage.js";
import { todayLocal } from "./utils.js";
import {
  syncItemUpsert,
  syncItemDelete,
  syncWeightUpsert,
  syncProfileUpsert,
  getPendingKeys,
  setSyncSession,
} from "./supabase/dataService.js";
import { rowToProfile } from "./supabase/mappers.js";
import { mergeRemoteAgenda } from "./agenda/agendaState.js";
import { mergeRemoteCar } from "./car/carState.js";
import { normalizeTransaction, normalizeBudget, normalizeGoal } from "./money/moneyModel.js";
import { mergeRemoteMoney } from "./money/moneyState.js";
import { validateWater } from "./today/waterModel.js";
import { mergeRemoteWater } from "./today/waterState.js";
import { mergeRemoteSteps } from "./run/stepsState.js";
import { validateSteps, normalizeStepGoal } from "./run/stepsModel.js";
import { normalizeHabit, normalizeCheck, normalizeStreakDay } from "./today/streakModel.js";
import { mergeRemoteHabits } from "./today/habitsState.js";
import { normalizePlan, normalizeRun, normalizeGymDays, NO_GYM } from "./run/runModel.js";
import { mergeRemoteRun } from "./run/runState.js";
import { normalizeWorkout, normalizeLog, normalizeMeasure, normalizePrefs, normalizeSession } from "./gym/gymModel.js";
import { mergeRemoteGym } from "./gym/gymState.js";
import { normalizeArea, normalizeAreas } from "./today/areasModel.js";
import { normalizeMorning } from "./today/morningModel.js";
import { normalizeCar, normalizeRefuel, normalizeExpense } from "./car/carModel.js";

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

// Agenda: valores por omissão e limites das definições do sono.
export const DEFAULT_SETTINGS = { sleepMinutes: 480, prepMinutes: 60, freeDayBedtime: null, defaultListsCreated: false, hasTimetable: false, moneyAutoDiary: true, moneyAutoCar: true, waterGoal: 8, glassMl: 250, streakWater: true, streakFood: true, streakRun: true, stepGoal: null, streakSteps: false, gymDays: NO_GYM, areas: normalizeAreas(null) };
export const SETTINGS_LIMITS = { sleepMinutes: { min: 240, max: 720, step: 15 }, prepMinutes: { min: 0, max: 240, step: 1 }, waterGoal: { min: 1, max: 40, step: 1 }, glassMl: { min: 50, max: 1000, step: 10 } };

// Camadas do calendário (só locais, nunca vão para a fila).
export const DEFAULT_LAYERS = { timetable: true, entries: true, lists: true, car: true, run: true, gym: true, habits: true };

function emptyAgenda() {
  return {
    entries: [],
    lists: [],
    listItems: [],
    settings: { ...DEFAULT_SETTINGS },
    timetable: { events: [], fetchedAt: null },
    layers: { ...DEFAULT_LAYERS },
  };
}

function emptyCar() {
  // activeCarId é só local: nunca vai para a fila.
  return { cars: [], refuels: [], expenses: [], activeCarId: null };
}

function currentMonth() {
  return todayLocal().slice(0, 7);
}

function emptyMoney() {
  // month é só local: nunca vai para a fila. As fontes automáticas estão nas settings.
  return { transactions: [], budgets: [], goals: [], month: currentMonth() };
}

const DEFAULT_PROFILE = { gender: "male", age: 30, weight: 78, height: 178, activity: "moderate", goal: "maintain", macroPlan: "moderate" };
const REAL_KEY = "calorias-orcamento-state-v2";
// Modo demonstração (para gravar vídeos): dados inventados noutra chave, só neste separador.
export const DEMO_KEY = "prumo-demo-state";
export const DEMO_FLAG = "prumo-demo";
// Dados novos para a demonstração: entram só no arranque (ao sair, a página ainda grava os antigos).
export const DEMO_NEXT = "prumo-demo-next";
export const isDemo = (() => { try { return sessionStorage.getItem(DEMO_FLAG) === "1"; } catch { return false; } })();
const STORAGE_KEY = isDemo ? DEMO_KEY : REAL_KEY;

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
    agenda: emptyAgenda(),
    car: emptyCar(),
    money: emptyMoney(),
    water: [], // copos de água por dia: { date, glasses, ml }
    steps: [], // passos por dia: { date, steps }
    habits: [],
    habitChecks: [],
    run: { plans: [], runs: [] },
    gym: { workouts: [], logs: [], measures: [], prefs: normalizePrefs(null), session: null }, // session: treino a meio, só deste aparelho
    streakDays: [], // a chama: { date, complete, rest, restored }
    morning: normalizeMorning(null), // resumo da manhã: só deste aparelho, nunca vai para a fila
    welcomed: false, // já viu as boas-vindas (só deste aparelho)
  };
}

export let state = emptyState("light");

const listeners = [];
export function onChange(listener) {
  listeners.push(listener);
}
// Várias alterações que são uma só para a pessoa: os ecrãs e a chama só veem o resultado final.
let batching = 0;
let changed = false;
export function batch(fn) {
  batching += 1;
  try {
    return fn();
  } finally {
    batching -= 1;
    if (!batching && changed) notify();
  }
}
function notify() {
  if (batching) { changed = true; return; }
  changed = false;
  listeners.forEach(listener => listener(state));
}

// Quando há sessão, currentUserId guarda o id Supabase. Mesmo sem sessão,
// se os dados locais já pertencem a uma conta (ownerId), as alterações vão
// para a fila dessa conta e são enviadas quando ela voltar a entrar.
let currentUserId = null;
// Não arma o envio automático: isso só acontece depois de o merge do login
// terminar (ver connectToSupabase), senão um envio podia ir antes do merge.
export function setUserId(userId) {
  currentUserId = userId;
}
export function getUserId() {
  return currentUserId;
}
export function syncUserId() {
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

// Para os módulos da Agenda: recebe o estado atual e devolve o próximo.
export function mutate(producer) {
  commit(producer(state));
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

// ---------- Validação da Agenda (entradas inválidas são descartadas) ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const asTime = value => (typeof value === "string" && TIME_RE.test(value.slice(0, 5)) ? value.slice(0, 5) : null);
const cleanText = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const asId = value => (typeof value === "string" && value ? value : null);

// Devolve a entrada válida ou null. Eventos exigem início e fim (fim > início);
// tarefas podem não ter hora, mas um fim sem início não é aceite.
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = raw.kind === "event" ? "event" : raw.kind === "task" ? "task" : null;
  const title = cleanText(raw.title, 200);
  const date = typeof raw.date === "string" ? raw.date.slice(0, 10) : "";
  if (!kind || !title || !DATE_RE.test(date)) return null;
  const startTime = asTime(raw.startTime);
  const endTime = startTime ? asTime(raw.endTime) : null;
  if (kind === "event" && !(startTime && endTime && endTime > startTime)) return null;
  if (endTime && endTime <= startTime) return null;
  return {
    id: asId(raw.id) || createId(),
    kind, title, date, startTime, endTime,
    done: !!raw.done,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    area: normalizeArea(raw.area),
  };
}

export function normalizeList(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = cleanText(raw.name, 60);
  if (!name) return null;
  return {
    id: asId(raw.id) || createId(),
    name,
    slug: typeof raw.slug === "string" && raw.slug ? raw.slug : null,
    position: Number.isInteger(Number(raw.position)) ? Number(raw.position) : 0,
  };
}

function validDueDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value.slice(0, 10))) return null;
  const date = value.slice(0, 10);
  const [y, m, d] = date.split("-").map(Number);
  const probe = new Date(y, m - 1, d);
  return probe.getFullYear() === y && probe.getMonth() === m - 1 && probe.getDate() === d ? date : null;
}

export function normalizeListItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = cleanText(raw.text, 200);
  const listId = asId(raw.listId);
  if (!text || !listId) return null;
  const dueDate = validDueDate(raw.dueDate);
  return {
    id: asId(raw.id) || createId(),
    listId, text,
    done: !!raw.done,
    position: Number.isInteger(Number(raw.position)) ? Number(raw.position) : 0,
    dueDate,
    dueTime: dueDate ? asTime(raw.dueTime) : null,
  };
}

function clampStep(value, { min, max, step }, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num / step) * step));
}

export function normalizeSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    sleepMinutes: clampStep(s.sleepMinutes, SETTINGS_LIMITS.sleepMinutes, DEFAULT_SETTINGS.sleepMinutes),
    prepMinutes: clampStep(s.prepMinutes, SETTINGS_LIMITS.prepMinutes, DEFAULT_SETTINGS.prepMinutes),
    freeDayBedtime: asTime(s.freeDayBedtime),
    defaultListsCreated: !!s.defaultListsCreated,
    hasTimetable: !!s.hasTimetable,
    moneyAutoDiary: s.moneyAutoDiary !== false,
    moneyAutoCar: s.moneyAutoCar !== false,
    waterGoal: clampStep(s.waterGoal ?? DEFAULT_SETTINGS.waterGoal, SETTINGS_LIMITS.waterGoal, DEFAULT_SETTINGS.waterGoal),
    glassMl: clampStep(s.glassMl ?? DEFAULT_SETTINGS.glassMl, SETTINGS_LIMITS.glassMl, DEFAULT_SETTINGS.glassMl),
    streakWater: s.streakWater !== false,
    streakFood: s.streakFood !== false,
    streakRun: s.streakRun !== false,
    stepGoal: normalizeStepGoal(s.stepGoal ?? null),
    streakSteps: s.streakSteps === true,
    gymDays: normalizeGymDays(s.gymDays),
    areas: normalizeAreas(s.areas),
  };
}

const validArray = (raw, normalize) => (Array.isArray(raw) ? raw.map(normalize).filter(Boolean) : []);

function validateLayers(raw) {
  const l = raw && typeof raw === "object" ? raw : {};
  return Object.fromEntries(Object.keys(DEFAULT_LAYERS).map(k => [k, typeof l[k] === "boolean" ? l[k] : DEFAULT_LAYERS[k]]));
}

function validateAgenda(raw) {
  const a = raw && typeof raw === "object" ? raw : {};
  const lists = validArray(a.lists, normalizeList);
  const listIds = new Set(lists.map(l => l.id));
  const timetable = a.timetable && typeof a.timetable === "object" ? a.timetable : {};
  return {
    entries: validArray(a.entries, normalizeEntry),
    lists,
    // Itens de uma lista que já não existe são descartados.
    listItems: validArray(a.listItems, normalizeListItem).filter(i => listIds.has(i.listId)),
    settings: normalizeSettings(a.settings),
    timetable: {
      events: Array.isArray(timetable.events) ? timetable.events.filter(e => e && typeof e === "object").map(e => ({ ...e, allDay: e.allDay === true })) : [],
      fetchedAt: typeof timetable.fetchedAt === "string" ? timetable.fetchedAt : null,
    },
    layers: validateLayers(a.layers),
  };
}

function validateCar(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  const cars = validArray(c.cars, normalizeCar);
  const carIds = new Set(cars.map(x => x.id));
  return {
    cars,
    // Abastecimentos e despesas de um carro que já não existe são descartados.
    refuels: validArray(c.refuels, normalizeRefuel).filter(r => carIds.has(r.carId)),
    expenses: validArray(c.expenses, normalizeExpense).filter(e => carIds.has(e.carId)),
    activeCarId: typeof c.activeCarId === "string" && c.activeCarId ? c.activeCarId : null,
  };
}

function validateMoney(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  const seen = new Set();
  // Um orçamento por categoria (o último ganha).
  const budgets = validArray(m.budgets, normalizeBudget).reverse().filter(b => !seen.has(b.category) && seen.add(b.category)).reverse();
  return {
    transactions: validArray(m.transactions, normalizeTransaction),
    budgets,
    goals: validArray(m.goals, normalizeGoal),
    // O mês mostrado volta ao atual quando falta ou é inválido.
    month: typeof m.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) ? m.month : currentMonth(),
  };
}

export function loadState() {
  const fallbackTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  if (isDemo) {
    const next = readJSON(DEMO_NEXT);
    if (next) writeJSON(DEMO_KEY, next);
    localStorage.removeItem(DEMO_NEXT);
  } else {
    localStorage.removeItem(DEMO_KEY);
  }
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
    agenda: validateAgenda(saved.agenda),
    car: validateCar(saved.car),
    money: validateMoney(saved.money),
    water: validateWater(saved.water),
    steps: validateSteps(saved.steps),
    habits: validArray(saved.habits, normalizeHabit),
    habitChecks: validArray(saved.habitChecks, normalizeCheck),
    streakDays: validArray(saved.streakDays, normalizeStreakDay),
    run: { plans: validArray(saved.run?.plans, normalizePlan), runs: validArray(saved.run?.runs, normalizeRun) },
    gym: {
      workouts: validArray(saved.gym?.workouts, normalizeWorkout), logs: validArray(saved.gym?.logs, normalizeLog),
      measures: validArray(saved.gym?.measures, normalizeMeasure), prefs: normalizePrefs(saved.gym?.prefs), session: normalizeSession(saved.gym?.session),
    },
    morning: normalizeMorning(saved.morning),
    // Quem já usava a app antes das boas-vindas não as vê.
    welcomed: saved.welcomed !== false,
  };
}

// Apaga os dados locais (usado no logout e ao trocar de conta). Mantém o tema.
export function resetLocalData() {
  // Nenhuma sessão de envio pode ficar armada para a conta anterior.
  setSyncSession(null);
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

export function setWelcomed() {
  commit({ ...state, welcomed: true });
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
  const ownerIsNull = state.ownerId === null;

  if (ownerIsNull) {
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

  // A Agenda é calculada antes do commit: se falhar, nada muda (nem o ownerId).
  // A ordem da fila mantém-se: alimentos acima, depois entradas, listas, itens, definições.
  const agenda = mergeRemoteAgenda(remote, userId, ownerIsNull);
  // Depois o carro (carros, abastecimentos, despesas), também antes do commit.
  const car = mergeRemoteCar(remote, userId, ownerIsNull);
  // E o dinheiro (movimentos, orçamentos, objetivos), igualmente antes do commit.
  const money = mergeRemoteMoney(remote, userId, ownerIsNull);
  const water = mergeRemoteWater(remote, userId, ownerIsNull);
  const steps = mergeRemoteSteps(remote, userId, ownerIsNull);
  const habits = mergeRemoteHabits(remote, userId, ownerIsNull);
  const run = mergeRemoteRun(remote, userId, ownerIsNull);
  const gym = mergeRemoteGym(remote, userId, ownerIsNull);
  commit({
    ...state, items, weightHistory: sortByDate(weightHistory), profile,
    agenda: { ...state.agenda, ...agenda }, car: { ...state.car, ...car }, money: { ...state.money, ...money }, water, steps, ...habits, run, gym, ownerId: userId,
    // Conta que já tinha perfil: não é nova, não precisa das boas-vindas.
    welcomed: state.welcomed || !!remote.profile,
  });
}
