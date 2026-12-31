// A língua vem primeiro: as outras partes já arrancam com o texto certo.
import { needsLangChoice, startTranslating } from "./i18n.js";
import { askLang, init as initLang } from "./langUI.js";
import { isDemo, loadState, state, onChange, setTheme, setUserId, getUserId, mergeRemoteState, resetLocalData, setCurrentDate, persistNow } from "./state.js";
import { init as initModalUI } from "./modalUI.js";
import { setIcon } from "./icons.js";
import { init as initProfileUI } from "./profileUI.js";
import { init as initDiaryUI } from "./diaryUI.js";
import { init as initWeightUI } from "./weightUI.js";
import { initPwa } from "./pwa.js";
import { initToast, showToast, todayLocal } from "./utils.js";
import { getSession, signOut } from "./auth.js";
import { init as initAuthUI, showAuthScreen, hideAuthScreen } from "./authUI.js";
import { ensureDefaultLists, flushPendingSettings, setHasTimetable } from "./agenda/agendaState.js";
import { init as initSettingsUI } from "./agenda/settingsUI.js";
import { init as initExportUI } from "./export/exportUI.js";
import { init as initCalendarUI, showCalendar, renderTimetableNote } from "./agenda/calendarUI.js";
import { init as initEntryModal } from "./agenda/entryModal.js";
import { init as initImportModal } from "./agenda/importModal.js";
import { init as initListsUI } from "./agenda/listsUI.js";
import { init as initSleepCard, setVisible as setSleepCardVisible } from "./agenda/sleepCard.js";
import { refreshTimetable, checkHasTimetable, invalidateTimetableRequests } from "./agenda/timetable.js";
import { init as initCarUI, showCar } from "./car/carUI.js";
import { init as initRunUI, showRun } from "./run/runUI.js";
import { init as initGymUI, showGym, leaveGym } from "./gym/gymUI.js";
import { init as initMoneyUI, showMoney } from "./money/moneyUI.js";
import { init as initTodayUI, setVisible as setTodayVisible } from "./today/todayUI.js";
import { init as initWelcome, maybeWelcome } from "./welcome.js";
import { init as initAdmin, checkAdmin } from "./admin/adminUI.js";
import { checkToday } from "./today/goalsUI.js";
import { evaluateYesterday } from "./today/habitsState.js";
import { refreshSteps } from "./run/stepsState.js";
import { init as initPush, disablePush, resumePush } from "./push.js";
import { uploadPendingPhotos, downloadMissingPhotos, clearLocalPhotos } from "./car/photoSync.js";
import { fetchRemoteState, flushOutbox, clearOutbox, hasPendingMutations, setSyncSession, isSyncSessionArmed } from "./supabase/dataService.js";

let themeShown = null;

function renderTheme() {
  document.documentElement.dataset.theme = state.theme;
  const next = state.theme === "dark" ? "sun" : "moon";
  if (themeShown === next) return;
  const icon = document.querySelector("#themeIcon");
  setIcon(icon, next);
  const first = themeShown === null;
  themeShown = next;
  if (first) return;
  // Troca de ícone com um leve desfoque, para a mudança não ser seca.
  if (icon?.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    icon.animate(
      [
        { filter: "blur(4px)", opacity: 0.3, transform: "scale(0.8)" },
        { filter: "blur(0)", opacity: 1, transform: "scale(1)" }
      ],
      { duration: 220, easing: "ease-out" }
    );
  }
}

async function handleSignOut() {
  const userId = getUserId();
  flushPendingSettings();
  await flushOutbox(userId);
  if (hasPendingMutations(userId)) {
    const leave = window.confirm(
      "Há alterações que ainda não chegaram à cloud (estás sem ligação?). Se saíres agora, perdem-se. Sair mesmo assim?"
    );
    if (!leave) return;
  }
  // Este aparelho deixa de receber o resumo da manhã desta conta.
  await disablePush();
  // Só depois do envio final deixa de haver sessão armada.
  setSyncSession(null);
  try {
    await signOut();
  } catch (err) {
    console.warn("Falha ao terminar sessão no Supabase:", err);
  }
  // Os dados desta conta não podem ficar no browser para a próxima pessoa.
  invalidateTimetableRequests();
  resetLocalData();
  clearOutbox();
  await clearLocalPhotos().catch(() => {});
  window.location.reload();
}

function bindShell() {
  document.querySelector("#themeToggle").addEventListener("click", () => {
    setTheme(state.theme === "dark" ? "light" : "dark");
  });

  document.querySelectorAll("[data-view]").forEach(btn => btn.addEventListener("click", () => {
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === btn.dataset.view));
    // O Perfil abre-se no cabeçalho; os outros na barra de baixo.
    document.querySelectorAll("[data-view]").forEach(n => {
      const on = n.dataset.view === btn.dataset.view;
      n.classList.toggle("active", on);
      if (on) n.setAttribute("aria-current", "page");
      else n.removeAttribute("aria-current");
    });
    // A cápsula de vidro desliza até ao separador aberto (o Perfil não está na barra).
    const nav = document.querySelector("#bottomNav");
    const index = [...nav.querySelectorAll(".nav-item")].findIndex(n => n.dataset.view === btn.dataset.view);
    nav.classList.toggle("no-active", index < 0);
    if (index >= 0) nav.style.setProperty("--i", String(index));
    window.scrollTo(0, 0);
    // Depois de a vista ficar visível (o calendário precisa de dimensões).
    if (btn.dataset.view === "agendaView") {
      showCalendar();
      // Só pede à função se houver link e a cópia local tiver mais de 1 hora.
      if (state.agenda.settings.hasTimetable) refreshTimetable();
    }
    setSleepCardVisible(btn.dataset.view === "agendaView");
    setTodayVisible(btn.dataset.view === "todayView");
    if (btn.dataset.view === "carView") showCar();
    if (btn.dataset.view === "runView") showRun();
    if (btn.dataset.view === "gymView") showGym(); else leaveGym();
    if (btn.dataset.view === "moneyView") showMoney();
  }));

  document.querySelector("#goToDiaryButton").addEventListener("click", () => {
    document.querySelector("[data-view='diaryView']").click();
  });

  document.querySelector("#signOutButton").addEventListener("click", handleSignOut);
}

// Liga-se ao Supabase em segundo plano: vai buscar o que já está na cloud,
// junta com o que existe localmente e envia a fila de alterações pendentes.
// A app nunca espera por isto — já está utilizável com os dados locais.
let connecting = false;
let failureToastShown = false; // um aviso por sequência de falhas
async function connectToSupabase(userId) {
  if (connecting) return;
  connecting = true;
  try {
    await runConnect(userId);
  } finally {
    connecting = false;
  }
}

// Fotos do carro: erros nunca estragam o login (sem logs da imagem nem da matrícula).
function syncCarPhotos() {
  uploadPendingPhotos()
    .then(downloadMissingPhotos)
    .catch((err) => console.warn("Fotos do carro:", err?.message));
}

async function runConnect(userId) {
  // Sem envio até o merge acabar (também ao trocar de conta).
  setSyncSession(null);
  // Dados locais de outra conta (ex.: alguém usou este browser antes) são descartados.
  if (state.ownerId && state.ownerId !== userId) {
    invalidateTimetableRequests();
    resetLocalData();
    disablePush();
    clearLocalPhotos().catch(() => {});
  }
  setUserId(userId);
  document.querySelector("#signOutButton").hidden = false;
  try {
    const remote = await fetchRemoteState(userId);
    mergeRemoteState(remote, userId);
    // Depois do merge: só cria as listas por omissão se nenhum dispositivo as criou.
    ensureDefaultLists();
    // Merge feito: a partir daqui o envio (temporizador, visibilidade, online) é seguro.
    setSyncSession(userId);
    failureToastShown = false;
    evaluateYesterday();
    checkToday();
    resumePush();
    checkAdmin();
    await flushOutbox(userId);
    syncCarPhotos();
    // Só do cliente: se há horário ligado (nunca o link) e depois atualiza a cópia.
    const has = await checkHasTimetable();
    if (has !== null) setHasTimetable(has);
    if (has !== false) refreshTimetable();
  } catch (err) {
    console.warn("Não foi possível sincronizar com o Supabase agora:", err);
    if (!failureToastShown) {
      failureToastShown = true;
      showToast("Sem ligação à cloud — a usar dados locais.");
    }
  }
}

const agendaActive = () => document.querySelector("#agendaView").classList.contains("active");

// Se a app ficar aberta depois da meia-noite e estava em "hoje", passa para o novo dia.
let lastKnownToday = todayLocal();
function handleDayChange() {
  const today = todayLocal();
  if (today === lastKnownToday) return;
  if (state.currentDate === lastKnownToday) setCurrentDate(today);
  lastKnownToday = today;
  checkToday();
}

// Há utilizador com sessão mas o merge do login ainda não aconteceu: tenta de novo.
function retryConnectIfNeeded() {
  const userId = getUserId();
  if (!userId || isSyncSessionArmed(userId)) return false;
  if (navigator.onLine) connectToSupabase(userId);
  return true;
}

function startApp() {
  startTranslating();
  initLang();
  bindShell();
  renderTheme();
  onChange(renderTheme);
  initToast();
  initModalUI();
  initProfileUI();
  initDiaryUI();
  initWeightUI();
  initSettingsUI();
  initExportUI();
  initEntryModal();
  initListsUI();
  initCalendarUI();
  initImportModal();
  initSleepCard();
  initCarUI();
  initRunUI();
  initGymUI();
  initMoneyUI();
  initTodayUI();
  initPush();
  initWelcome();
  initAdmin();

  // Sincroniza ao sair/esconder a app (best effort) e verifica a mudança de dia ao voltar.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      persistNow();
      flushPendingSettings();
      flushOutbox(getUserId());
      setSleepCardVisible(false);
      setTodayVisible(false);
    } else {
      retryConnectIfNeeded();
      handleDayChange();
      resumePush();
      // Os passos que o telemóvel mandou entretanto.
      refreshSteps().then(() => { evaluateYesterday(); checkToday(); }).catch(() => {});
      setTodayVisible(document.querySelector("#todayView").classList.contains("active"));
      // O cartão do sono pode estar desatualizado (o intervalo para em segundo plano).
      if (agendaActive()) {
        setSleepCardVisible(true);
        renderTimetableNote();
      }
    }
  });

  // Ao voltar a ter rede, envia o que ficou na fila.
  // Se o login ainda não juntou os dados (falhou offline), repete isso em vez de enviar.
  window.addEventListener("online", () => {
    if (!retryConnectIfNeeded()) {
      flushOutbox(getUserId());
      if (isSyncSessionArmed(getUserId())) syncCarPhotos();
    }
  });
}

async function boot() {
  initPwa();
  loadState();
  // Só no modo sem conta (dados nunca sincronizados): as listas por omissão
  // existem logo e, no login, reconcileDefaultLists junta-as às remotas.
  // Com conta, espera pelo merge: criar aqui poria na fila definições por
  // omissão que esmagariam as da cloud (ver connectToSupabase).
  if (!state.ownerId) ensureDefaultLists();
  startApp();

  // Demonstração: dados inventados, sem conta nem envios.
  if (isDemo) {
    hideAuthScreen();
    return;
  }

  // Instalação nova: primeiro a língua, depois a conta, o perfil e a visita.
  if (needsLangChoice) await askLang();

  let session = null;
  try {
    session = await getSession();
  } catch {
    // Sem ligação ou Supabase mal configurado — segue para o ecrã de login,
    // onde "Continuar sem conta" garante que a app continua usável offline.
  }

  initAuthUI(async authSession => {
    hideAuthScreen();
    if (authSession?.user) await connectToSupabase(authSession.user.id);
    maybeWelcome();
  });

  if (session?.user) {
    hideAuthScreen();
    await connectToSupabase(session.user.id);
    maybeWelcome();
  } else {
    showAuthScreen();
  }
}

// Noutra língua o dicionário carrega antes (await em i18n.js) e o DOMContentLoaded já pode ter passado.
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
