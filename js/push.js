// push.js
// Resumo da manhã: autorização, subscrição deste aparelho e as mensagens dos
// próximos dias. O texto é feito aqui (morningModel.js); o servidor só o entrega.

import { state, mutate, onChange, getUserId } from "./state.js";
import { supabase } from "./supabase/supabaseClient.js";
import { isSyncSessionArmed } from "./supabase/dataService.js";
import { debounce } from "./storage.js";
import { todayLocal, addDays, showToast } from "./utils.js";
import { morningMessages, normalizeMorning } from "./today/morningModel.js";
import { upcomingRuns } from "./run/runState.js";
import { plannedBetween } from "./gym/gymState.js";
import { streakInfo } from "./today/streakModel.js";
import { autoExpenses, monthSummary, daysInMonth } from "./money/moneyCalc.js";

const $ = selector => document.querySelector(selector);
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function setMorning(patch) {
  mutate(s => ({ ...s, morning: normalizeMorning({ ...s.morning, ...patch }) }));
}

// O que ainda dá para gastar por dia até ao fim do mês (orçamentos; sem eles, o que sobra).
function moneyPerDay(today) {
  const ym = today.slice(0, 7);
  const { moneyAutoDiary, moneyAutoCar } = state.agenda.settings;
  const auto = autoExpenses({ items: state.items, refuels: state.car.refuels, carExpenses: state.car.expenses, auto: { diary: moneyAutoDiary, car: moneyAutoCar } }, ym);
  const { income, expense, balance } = monthSummary(state.money.transactions, auto, ym);
  const budget = state.money.budgets.reduce((sum, b) => sum + b.limit, 0);
  const left = budget > 0 ? budget - expense : income > 0 ? balance : 0;
  return left > 0 ? left / (daysInMonth(ym) - Number(today.slice(8, 10)) + 1) : 0;
}

function buildMessages() {
  const today = todayLocal();
  const { entries, lists, listItems, timetable, settings } = state.agenda;
  return morningMessages({
    now: new Date(), morning: state.morning, settings, events: timetable.events, entries, lists, listItems,
    runs: upcomingRuns(today), gym: plannedBetween(today, addDays(today, 8), today), habits: state.habits, checks: state.habitChecks, perDay: moneyPerDay(today), streak: streakInfo(state.streakDays, today).count,
  });
}

const currentSubscription = async () => (supported() ? (await navigator.serviceWorker.ready).pushManager.getSubscription() : null);

let lastSent = null;
async function upload(subscription, force = false) {
  const messages = buildMessages();
  const key = JSON.stringify([subscription.endpoint, messages]);
  if (!force && key === lastSent) return;
  const { keys } = subscription.toJSON();
  const { error } = await supabase.rpc("save_push", { p_endpoint: subscription.endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_messages: messages });
  if (error) throw new Error("save_push");
  lastSent = key;
}

// Volta a preparar as mensagens quando alguma coisa muda (só com sessão e depois do merge).
async function refresh() {
  const userId = getUserId();
  if (!state.morning.on || !userId || !isSyncSessionArmed(userId) || !navigator.onLine || !supported()) return;
  try {
    // A autorização foi tirada no telemóvel.
    if (Notification.permission !== "granted") return setMorning({ on: false });
    const subscription = await currentSubscription();
    if (subscription) await upload(subscription);
    else await upload(await subscribe());
  } catch (err) {
    console.warn("Resumo da manhã:", err?.message);
  }
}
const refreshSoon = debounce(refresh, 4000);
// Ao abrir a app: prepara os próximos dias (também se nada mudou).
export const resumePush = () => refreshSoon();

async function subscribe() {
  const { data, error } = await supabase.functions.invoke("resumo", { method: "GET" });
  if (error || !data?.publicKey) throw new Error("public_key");
  const raw = atob(data.publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) });
}

async function enable() {
  // Tem de ser o primeiro passo depois do toque (regra do iPhone).
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    showToast("As notificações estão bloqueadas. Autoriza-as nas definições do telemóvel");
    return;
  }
  const subscription = await currentSubscription() ?? await subscribe();
  await upload(subscription, true);
  setMorning({ on: true });
  showToast("Resumo da manhã ligado");
}

// Ao sair da conta ou ao desligar: este aparelho deixa de receber.
export async function disablePush() {
  lastSent = null;
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    await supabase.rpc("delete_push", { p_endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  } catch (err) {
    console.warn("Resumo da manhã:", err?.message);
  }
}

// ---------- Definições ----------

let busy = false;

function render() {
  const { on, mode, time } = state.morning;
  const loggedIn = !!getUserId();
  const ok = supported() && loggedIn;
  $("#morningNote").textContent = !supported()
    ? (isIos() ? "No iPhone, adiciona primeiro o Prumo ao ecrã principal e abre-o a partir daí." : "Este browser não deixa enviar notificações.")
    : !loggedIn ? "Entra na tua conta para receberes o resumo."
      : "Uma notificação com as aulas, as tarefas, os hábitos e o que podes gastar nesse dia.";
  const toggle = $("#morningToggle");
  toggle.hidden = !ok;
  toggle.disabled = busy;
  toggle.textContent = on ? "Desligar" : "Ligar";
  toggle.className = on ? "secondary-button" : "primary-button";
  $("#morningOptions").hidden = !ok || !on;
  $("#morningTest").hidden = !ok || !on;
  $("#morningMode").value = mode;
  if (document.activeElement !== $("#morningTime")) $("#morningTime").value = time;
  $("#morningTimeLabel").textContent = mode === "wake" ? "Sem horário nem hora de deitar, às" : "Hora";
}

async function withBusy(fn) {
  busy = true;
  render();
  try {
    await fn();
  } catch (err) {
    console.warn("Resumo da manhã:", err?.message);
    showToast("Não deu para ligar agora. Tenta outra vez");
  } finally {
    busy = false;
    render();
  }
}

async function sendTest() {
  const subscription = await currentSubscription();
  const { error } = subscription
    ? await supabase.functions.invoke("resumo", { body: { action: "test", endpoint: subscription.endpoint } })
    : { error: true };
  if (!error) return showToast("Teste enviado. Deve chegar dentro de segundos");
  return showToast(error?.context?.status === 429 ? "Espera um minuto antes de outro teste" : "O teste não chegou a sair. Tenta outra vez");
}

export function init() {
  $("#morningToggle").addEventListener("click", () => withBusy(state.morning.on
    ? async () => { await disablePush(); setMorning({ on: false }); showToast("Resumo da manhã desligado"); }
    : enable));
  $("#morningMode").addEventListener("change", e => setMorning({ mode: e.target.value }));
  $("#morningTime").addEventListener("change", e => { if (e.target.value) setMorning({ time: e.target.value }); });
  $("#morningTest").addEventListener("click", () => withBusy(sendTest));
  $("#agendaSettingsButton").addEventListener("click", render);
  onChange(() => {
    render();
    if (state.morning.on) refreshSoon();
  });
  render();
}
