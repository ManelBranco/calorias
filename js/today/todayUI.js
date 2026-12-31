// todayUI.js
// Ecrã Hoje: o dia, a escrita rápida, o plano, os quatro resumos e o ano em dias.
// Só junta o que os outros separadores já guardam. Tudo com DOM/textContent.

import { state, onChange } from "../state.js";
import { todayLocal, parseLocalDate, addDays, numberFormatter, showToast } from "../utils.js";
import { calculateProfile } from "../tdee.js";
import { computeSleepPlan } from "../agenda/sleep.js";
import { openDialog as openAgendaSettings } from "../agenda/settingsUI.js";
import {
  addEntry, removeEntry, toggleEntryDone, addList, addListItem, setListItemDue, removeListItem, toggleListItem,
} from "../agenda/agendaState.js";
import { getActiveCar } from "../car/carState.js";
import { carReminders } from "../car/carCalc.js";
import { addTransaction, removeTransaction } from "../money/moneyState.js";
import { autoExpenses, monthSummary } from "../money/moneyCalc.js";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "../money/moneyModel.js";
import { el, eur, formatDate } from "../money/moneyFormat.js";
import { formatKm } from "../car/carFormat.js";
import { upcomingRuns } from "../run/runState.js";
import { plannedBetween } from "../gym/gymState.js";
import { openLogged, openPlanned } from "../gym/gymUI.js";
import { km, KIND_LABELS } from "../run/runFormat.js";
import { icon } from "../icons.js";
import { parseCapture } from "./quickCapture.js";
import { MAX_GLASSES, glassesOn } from "./waterModel.js";
import { addGlasses } from "./waterState.js";
import { stepsOn } from "../run/stepsModel.js";
import { dayPlan, progress, nextUp, activityByDay, yearRows } from "./todayModel.js";
import { init as initGoals, renderFlame, renderHabits } from "./goalsUI.js";
import { init as initAreas, renderAreas, openMonth } from "./areasUI.js";
import { toggleHabit } from "./habitsState.js";
import { openEntryModal } from "../agenda/entryModal.js";
import { init as initWeek, renderTeaser } from "./weekUI.js";
import { canListen, startListening, spokenToText } from "./voice.js";
import { locale, lang, t, dayNames, monthNames, capitalize } from "../i18n.js";

const $ = selector => document.querySelector(selector);
const REFRESH_MS = 60 * 1000;
const WEEKDAYS = lang === "pt" ? ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"] : dayNames().map(capitalize);
const MONTHS = lang === "pt" ? ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] : monthNames();
// "22 de dezembro" / "22 December" / "22 de diciembre"
const dayMonth = (day, m) => (lang === "en" ? `${day} ${MONTHS[m]}` : `${day} de ${MONTHS[m]}`);
const CATEGORY_LABELS = new Map([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map(c => [c.id, c.label]));
const LIST_NAMES = { compras: "Compras", nao_esquecer: "Não esquecer" };
const CAR_LABELS = { inspecao: "Inspeção", iuc: "IUC", seguro: "Seguro", oleo: "Óleo" };

let timer = null;
const shown = {}; // último modelo desenhado em cada parte (só se redesenha o que mudou)
let days = new Map();

const isActive = () => $("#todayView").classList.contains("active");
const openView = view => $(`.bottom-nav [data-view="${view}"]`).click();

function relativeDay(date) {
  const today = todayLocal();
  if (date === today) return t("hoje");
  if (date === addDays(today, 1)) return t("amanhã");
  if (date === addDays(today, -1)) return t("ontem");
  const d = parseLocalDate(date);
  const label = `${WEEKDAYS[d.getDay()].slice(0, 3).toLowerCase()}, ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
  return date.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${d.getFullYear()}`;
}

// Redesenha só quando o modelo muda e devolve o foco ao mesmo botão.
function paint(root, name, model, build) {
  const key = JSON.stringify(model);
  if (shown[name] === key) return;
  shown[name] = key;
  const active = document.activeElement;
  const focusKey = active && root.contains(active) ? active.dataset.key : null;
  root.replaceChildren(...build(model));
  if (focusKey) root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

// ---------- O dia e o fio de prumo ----------

function renderHero(now, plan) {
  const { done, total, share } = progress(plan);
  const up = nextUp(plan, now);
  $("#todayWeekday").textContent = WEEKDAYS[now.getDay()];
  $("#todayDay").textContent = String(now.getDate());
  $("#todayMonth").textContent = lang === "en" ? MONTHS[now.getMonth()] : `de ${MONTHS[now.getMonth()]}`;
  $("#todayDate").setAttribute("aria-label", `${WEEKDAYS[now.getDay()]}, ${dayMonth(now.getDate(), now.getMonth())}`);

  let lead = "Dia livre";
  let text = "Escreve em baixo o que queres fazer";
  if (total && !up) {
    lead = "Tudo feito";
    text = total === 1 ? "A única coisa de hoje está feita" : `As ${total} coisas de hoje estão feitas`;
  } else if (up) {
    lead = up.state === "now" ? `Agora, até às ${up.item.endTime}` : up.state === "next" ? `A seguir, às ${up.item.time}` : "Por fazer";
    text = up.item.title;
  }
  $("#todayLead").textContent = lead;
  $("#todayNext").textContent = text;

  const plumb = $("#todayPlumb");
  plumb.hidden = total === 0;
  plumb.setAttribute("aria-label", t("{0} de {1} feitas hoje", done, total));
  plumb.style.setProperty("--share", String(share));
  plumb.classList.toggle("is-done", total > 0 && done === total);
  $("#todayCount").textContent = t("{0} de {1}", done, total);
  // Uma marca por cada coisa do dia (até 12, para não virar ruído).
  const marks = total > 1 && total <= 12 ? total - 1 : 0;
  paint($("#todayMarks"), "marks", [marks, total], () => Array.from({ length: marks }, (_, i) => {
    const mark = el("i");
    mark.style.top = `${((i + 1) / total) * 100}%`;
    return mark;
  }));
}

// ---------- Plano ----------

function planRow(item) {
  const li = el("li", `plan-row${item.done ? " is-done" : ""}`);
  li.append(el("span", "plan-time", item.time ?? ""));
  const editable = item.source === "entry" || item.source === "habit";
  const text = el(editable ? "button" : "span", `plan-text${editable ? " habit-name" : ""}`, item.title);
  if (editable) {
    text.type = "button";
    text.dataset.key = `open-${item.key}`;
    text.addEventListener("click", () => openEntryModal(item.source === "habit" ? { habit: { id: item.id }, date: todayLocal() } : { entry: { id: item.id } }));
  }
  if (item.detail) text.append(el("small", "", item.detail));
  li.append(text);
  if (item.source === "run" && !item.done) {
    const b = el("button", "text-button", "Abrir");
    b.type = "button";
    b.dataset.key = item.key;
    b.setAttribute("aria-label", t("Abrir a Corrida"));
    b.addEventListener("click", () => openView("runView"));
    li.append(b);
  } else if (item.source === "gym") {
    const b = el("button", "text-button", item.done ? "Ver" : "Abrir");
    b.type = "button";
    b.dataset.key = item.key;
    b.setAttribute("aria-label", `${t(item.done ? "Ver" : "Abrir")}: ${item.title}`);
    b.addEventListener("click", () => (item.done ? openLogged(item.id) : openPlanned(item.id, todayLocal())));
    li.append(b);
  } else if (item.canToggle) {
    const b = el("button", "plan-check");
    b.type = "button";
    b.dataset.key = item.key;
    b.setAttribute("aria-pressed", String(item.done));
    b.setAttribute("aria-label", t("{0}: feito", item.title));
    b.append(icon("check"));
    b.addEventListener("click", () => {
      if (item.source === "entry") toggleEntryDone(item.id);
      else if (item.source === "habit") toggleHabit(item.id, todayLocal());
      else toggleListItem(item.id);
    });
    li.append(b);
  } else if (item.done) {
    const ended = el("span", "plan-ended");
    ended.append(icon("check"), el("span", "sr-only", "Terminou"));
    li.append(ended);
  }
  return li;
}

function renderPlan(plan) {
  paint($("#todayPlan"), "plan", plan, items => (items.length
    ? items.map(planRow)
    : [el("li", "plan-empty", "Nada marcado. As aulas, tarefas e listas com data de hoje aparecem aqui.")]));
}

// ---------- Resumos ----------

function tile({ key, label, iconName, value, unit, note, share, warn, go, target }) {
  const b = el("button", `today-tile${warn ? " is-warn" : ""}`);
  b.type = "button";
  b.dataset.key = key;
  const head = el("span", "tile-head");
  head.append(icon(iconName), label);
  const number = el("span", "tile-value", value);
  if (unit) number.append(el("small", "", ` ${unit}`));
  const foot = el("span", "tile-note");
  if (warn) foot.append(icon("triangle-alert"));
  foot.append(note);
  b.append(head, number, foot);
  if (share !== undefined) {
    const track = el("span", "tile-track");
    const fill = el("span");
    fill.style.width = `${Math.min(100, Math.max(0, share * 100))}%`;
    track.append(fill);
    b.append(track);
  }
  b.addEventListener("click", () => {
    if (go === "settings") return openAgendaSettings();
    openView(go);
    if (target) $(target).scrollIntoView({ block: "center" });
    return undefined;
  });
  return b;
}

function foodTile(today) {
  const goal = Math.round(calculateProfile(state.profile).dailyGoal);
  const eaten = Math.round(state.items.reduce((sum, i) => (i.date === today ? sum + (Number(i.calories) || 0) : sum), 0));
  const over = eaten > goal;
  return {
    key: "food", label: "Calorias", iconName: "utensils", go: "diaryView", warn: over,
    value: numberFormatter.format(Math.abs(goal - eaten)), unit: "kcal",
    note: over ? "acima do objetivo" : eaten ? `por comer, de ${numberFormatter.format(goal)}` : "para hoje",
    share: goal > 0 ? eaten / goal : 0,
  };
}

function moneyTile(today) {
  const ym = today.slice(0, 7);
  const { moneyAutoDiary, moneyAutoCar } = state.agenda.settings;
  const auto = autoExpenses({
    items: state.items, refuels: state.car.refuels, carExpenses: state.car.expenses,
    auto: { diary: moneyAutoDiary, car: moneyAutoCar },
  }, ym);
  const { income, expense, balance } = monthSummary(state.money.transactions, auto, ym);
  const base = { key: "money", label: "Dinheiro", iconName: "wallet", go: "moneyView" };
  if (income <= 0) return { ...base, value: eur(expense), note: "gastos este mês" };
  if (balance < 0) return { ...base, value: eur(-balance), note: "gastos a mais este mês", warn: true, share: 1 };
  return { ...base, value: eur(balance), note: "sobram este mês", share: expense / income };
}

function sleepTile(now) {
  const { settings, timetable } = state.agenda;
  const plan = computeSleepPlan({ now, events: timetable.events, settings });
  const base = { key: "sleep", label: "Deitar", iconName: "moon" };
  if (plan.status !== "ok") return { ...base, value: "Definir", note: "a tua hora de deitar", go: "settings" };
  return {
    ...base, go: "agendaView", value: plan.bedtime,
    note: plan.bedtimePassed ? `já passou, acorda às ${plan.wake}` : `para acordar às ${plan.wake}`,
  };
}

function carTile(today) {
  const base = { key: "car", label: "Carro", iconName: "car", go: "carView" };
  const car = getActiveCar();
  if (!car) return { ...base, value: "Juntar", note: "o teu carro e os prazos" };
  const own = list => list.filter(x => x.carId === car.id);
  const r = carReminders(car, own(state.car.refuels), own(state.car.expenses), today)[0];
  if (!r) return { ...base, value: "Em dia", note: "sem prazos à vista" };
  const name = CAR_LABELS[r.kind] ?? "Prazo";
  if (!r.date) {
    return { ...base, value: formatKm(Math.abs(r.remainingKm)), unit: "km", note: r.overdue ? "óleo em atraso" : "até mudar o óleo", warn: r.overdue };
  }
  const left = Math.round((parseLocalDate(r.date) - parseLocalDate(today)) / 86400000);
  if (r.overdue || left < 0) return { ...base, value: name, note: `em atraso desde ${formatDate(r.date)}`, warn: true };
  return {
    ...base, value: left === 0 ? "Hoje" : numberFormatter.format(left),
    unit: left === 0 ? "" : left === 1 ? "dia" : "dias", note: `${name} a ${formatDate(r.date)}`,
  };
}

// Só aparece a quem escolheu um objetivo de passos.
function stepsTile(today) {
  const { stepGoal } = state.agenda.settings;
  if (!stepGoal) return [];
  const n = stepsOn(state.steps, today);
  return [{
    key: "steps", label: "Passos", iconName: "run", go: "runView", target: "#stepsCard", value: numberFormatter.format(n),
    note: n >= stepGoal ? "objetivo cumprido" : t("de {0} por dia", numberFormatter.format(stepGoal)), share: n / stepGoal,
  }];
}

function renderTiles(now, today) {
  paint($("#todayTiles"), "tiles", [foodTile(today), moneyTile(today), sleepTile(now), carTile(today), ...stepsTile(today)], models => models.map(tile));
}

// ---------- Água ----------

const litersFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

function renderWater(today) {
  const n = glassesOn(state.water, today);
  const { waterGoal, glassMl } = state.agenda.settings;
  const ml = state.water.find(d => d.date === today)?.ml ?? glassMl;
  const drunk = `${litersFormatter.format((n * ml) / 1000)} L`;
  const left = waterGoal - n;
  $("#waterGoalText").textContent = waterGoal === 1 ? "1 copo" : `${waterGoal} copos`;
  $("#waterCount").textContent = String(n);
  $("#waterNote").textContent = left > 0
    ? (left === 1 ? t("{0}, falta 1 copo", drunk) : t("{0}, faltam {1} copos", drunk, left))
    : t("{0}, já chega por hoje", drunk);
  $("#waterGlass").style.setProperty("--level", String(Math.min(1, n / waterGoal)));
  $("#waterLess").disabled = n === 0;
  $("#waterMore").disabled = n >= MAX_GLASSES;
}

// Ao juntar um copo cai uma gota e a água abana; só acontece com o toque.
function splash() {
  const glass = $("#waterGlass");
  if (!glass.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  glass.querySelector(".glass-drop").animate(
    [{ transform: "translateY(-14px)", opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: "translateY(52px)", opacity: 1 }],
    { duration: 320, easing: "cubic-bezier(0.55, 0, 1, 0.45)" }
  );
  glass.querySelector(".glass-surface").animate(
    [0, 5, -4, 2.5, -1, 0].map(deg => ({ transform: `rotate(${deg}deg)` })),
    { duration: 900, delay: 260, easing: "ease-out" }
  );
}

function changeWater(delta) {
  const today = todayLocal();
  const before = glassesOn(state.water, today);
  if (addGlasses(today, delta) > before) splash();
}

// ---------- O ano em dias ----------

function describeDay(date) {
  const kinds = [...(days.get(date) ?? [])];
  const d = parseLocalDate(date);
  return `${dayMonth(d.getDate(), d.getMonth())}: ${kinds.length ? kinds.map(k => t(k)).join(", ") : t("sem registos")}`;
}

function renderYear(today) {
  days = activityByDay({
    items: state.items, entries: state.agenda.entries, transactions: state.money.transactions,
    refuels: state.car.refuels, carExpenses: state.car.expenses, weights: state.weightHistory, water: state.water, steps: state.steps, stepGoal: state.agenda.settings.stepGoal, runs: state.run.runs, logs: state.gym.logs, checks: state.habitChecks,
  }, today);
  const year = today.slice(0, 4);
  const logged = [...days.keys()].filter(d => d.startsWith(year)).length;
  const total = logged === 1 ? t("1 dia com registos em {0}", year) : t("{0} dias com registos em {1}", logged, year);

  const rows = yearRows(days, today);
  const grid = $("#todayYear");
  grid.setAttribute("aria-label", total);
  paint(grid, "year", [today, rows.map(row => row.map(c => c.level))], () => rows.map((row, m) => {
    const line = el("button", "year-row");
    line.type = "button";
    line.dataset.key = `month-${m}`;
    line.disabled = row[0].level === null;
    line.setAttribute("aria-label", t("Resumo de {0}", MONTHS[m]));
    line.addEventListener("click", e => {
      const cell = document.elementFromPoint(e.clientX, e.clientY);
      openMonth(row[0].date.slice(0, 7), line.contains(cell) ? cell.dataset.date : undefined);
    });
    line.append(el("span", "year-month", MONTHS[m].slice(0, 3)));
    row.forEach(({ date, level }) => {
      const cell = el("i", date === today ? "is-today" : "");
      if (level === null) cell.dataset.future = "";
      else { cell.dataset.level = String(level); cell.dataset.date = date; }
      line.append(cell);
    });
    return line;
  }));
  const note = $("#todayYearNote");
  note.textContent = note.dataset.date ? describeDay(note.dataset.date) : total;
}

// Passar o dedo ou o rato pelos dias diz o que lá está.
function bindYear() {
  const grid = $("#todayYear");
  const show = event => {
    const cell = document.elementFromPoint(event.clientX, event.clientY);
    const date = grid.contains(cell) ? cell.dataset.date : null;
    if (!date) return;
    const note = $("#todayYearNote");
    note.dataset.date = date;
    note.textContent = describeDay(date);
  };
  grid.addEventListener("pointerdown", show);
  grid.addEventListener("pointermove", show);
}

// ---------- Escrita rápida ----------

function describe(p) {
  if (p.kind === "entry") {
    return { icon: "calendar", text: p.title, where: p.startTime ? t("Agenda, {0} às {1}", relativeDay(p.date), p.startTime) : t("Agenda, {0}", relativeDay(p.date)) };
  }
  if (p.kind === "list") {
    const due = p.dueDate ? (p.dueTime ? t(", {0} às {1}", relativeDay(p.dueDate), p.dueTime) : `, ${relativeDay(p.dueDate)}`) : "";
    return { icon: p.slug === "compras" ? "shopping-cart" : "check", text: p.text, where: t("Lista {0}{1}", t(LIST_NAMES[p.slug]), due) };
  }
  const label = CATEGORY_LABELS.get(p.category) ?? "Outros";
  const day = p.date === todayLocal() ? "" : `, ${relativeDay(p.date)}`;
  return { icon: "wallet", text: p.note ?? label, where: t(p.kind === "income" ? "Receita de {0} em {1}{2}" : "Despesa de {0} em {1}{2}", eur(p.amount), t(label), day) };
}

// Mostra para onde vai cada linha antes de guardar.
function renderPreview() {
  const input = $("#captureInput");
  input.style.height = "auto";
  if (input.scrollHeight) input.style.height = `${input.scrollHeight + 2}px`;
  const parsed = parseCapture(input.value, new Date(), lang);
  // Vazio: os exemplos ocupam a linha toda; com texto, aparece o botão.
  $("#captureButton").hidden = parsed.length === 0;
  $("#captureExamples").hidden = parsed.length > 0;
  $("#capturePreview").replaceChildren(...parsed.map(p => {
    const d = describe(p);
    const li = el("li");
    const text = el("span", "", d.text);
    text.append(el("small", "", d.where));
    li.append(icon(d.icon), text);
    return li;
  }));
}

function listFor(slug) {
  const name = LIST_NAMES[slug];
  return state.agenda.lists.find(l => l.slug === slug)
    ?? state.agenda.lists.find(l => l.name.toLowerCase() === name.toLowerCase())
    ?? addList(name);
}

// Guarda uma linha e devolve a função que a desfaz.
function save(p) {
  if (p.kind === "entry") {
    const { id } = addEntry({ kind: "task", title: p.title, date: p.date, startTime: p.startTime });
    return () => removeEntry(id);
  }
  if (p.kind === "list") {
    const { id } = addListItem(listFor(p.slug).id, p.text);
    if (p.dueDate) setListItemDue(id, { dueDate: p.dueDate, dueTime: p.dueTime });
    return () => removeListItem(id);
  }
  const { id } = addTransaction({ kind: p.kind, amount: p.amount, category: p.category, note: p.note, date: p.date });
  return () => removeTransaction(id);
}

function submitCapture() {
  const input = $("#captureInput");
  const parsed = parseCapture(input.value, new Date(), lang);
  if (!parsed.length) return;
  const original = input.value;
  const undo = [];
  try {
    parsed.forEach(p => undo.push(save(p)));
  } catch (err) {
    // Tudo ou nada: o texto fica na caixa para corrigir.
    undo.reverse().forEach(fn => fn());
    console.warn("Escrita rápida:", err?.message);
    showToast("Não deu para guardar. Revê o texto e tenta outra vez");
    return;
  }
  input.value = "";
  renderPreview();
  showToast(parsed.length === 1 ? `Guardado: ${describe(parsed[0]).where}` : `${parsed.length} coisas arrumadas`, {
    actionLabel: "Anular",
    onAction: () => {
      undo.reverse().forEach(fn => fn());
      if (!input.value) { input.value = original; renderPreview(); }
    },
  });
}

// ---------- Falar ----------

const KEYBOARD_HINT = "Usa o microfone do teclado para ditar";
let stopListening = null;

function setListening(stop) {
  stopListening = stop;
  const mic = $("#captureMic");
  mic.classList.toggle("is-listening", !!stop);
  mic.setAttribute("aria-pressed", String(!!stop));
  $("#captureHeard").textContent = stop ? "Estou a ouvir…" : "";
}

function listen() {
  const input = $("#captureInput");
  if (stopListening) return stopListening();
  if (!canListen()) {
    input.focus();
    return showToast(KEYBOARD_HINT);
  }
  try {
    setListening(startListening({
      onPartial: text => { $("#captureHeard").textContent = text; },
      onDone: text => {
        setListening(null);
        const lines = spokenToText(text, lang);
        if (!lines) return;
        input.value = input.value.trim() ? `${input.value.trimEnd()}\n${lines}` : lines;
        renderPreview();
      },
      onError: code => {
        setListening(null);
        if (code === "aborted") return;
        if (code === "no-speech") return showToast("Não ouvi nada. Toca e fala outra vez");
        if (code === "network") return showToast("Falar precisa de internet");
        input.focus();
        showToast(code === "not-allowed" ? `O microfone está bloqueado. ${KEYBOARD_HINT}` : KEYBOARD_HINT);
      },
    }));
  } catch {
    setListening(null);
    showToast(KEYBOARD_HINT);
  }
  return undefined;
}

// Corridas de hoje para o plano do dia: as feitas e a que falta.
function todaysRuns(today) {
  const done = state.run.runs.filter(r => r.date === today)
    .map(r => ({ id: r.id, date: today, title: t(r.walk ? "Caminhada" : "Corrida"), detail: `${km(r.km)} km`, done: true }));
  const open = done.length ? [] : upcomingRuns(today).filter(r => r.date === today)
    .map(r => ({ kind: r.kind, date: today, title: t(KIND_LABELS[r.kind]), detail: `${km(r.km)} km`, done: false }));
  return [...done, ...open];
}

// Treinos do ginásio de hoje: os feitos e os que faltam.
function todaysGym(today) {
  const min = n => (n ? `${n} min` : "");
  return [
    ...state.gym.logs.filter(l => l.date === today).map(l => ({ id: l.id, date: today, title: l.name, detail: min(l.min), time: l.time, done: true })),
    ...plannedBetween(today, addDays(today, 1), today).map(w => ({ id: w.id, date: today, title: w.name, detail: min(w.min), time: w.time, done: false })),
  ];
}

// ---------- Ciclo de vida ----------

function render() {
  if (!isActive()) return;
  const now = new Date();
  const today = todayLocal();
  const { entries, listItems, lists, timetable } = state.agenda;
  const plan = dayPlan({ now, events: timetable.events, entries, listItems, lists, runs: todaysRuns(today), gym: todaysGym(today), habits: state.habits, checks: state.habitChecks });
  renderHero(now, plan);
  renderTeaser(today);
  renderFlame(today);
  renderPlan(plan);
  renderHabits(today);
  renderWater(today);
  renderTiles(now, today);
  renderYear(today);
  renderAreas(today);
}

// Com o ecrã à vista, acompanha o relógio (próxima coisa, aulas que acabam, mudança de dia).
export function setVisible(visible) {
  clearInterval(timer);
  timer = null;
  if (!visible) { stopListening?.(); return; }
  render();
  timer = setInterval(render, REFRESH_MS);
}

export function init() {
  initGoals();
  initWeek();
  initAreas({ describeDay: date => ({ level: days.get(date)?.size ?? 0, text: describeDay(date) }) });
  onChange(render);
  const input = $("#captureInput");
  input.addEventListener("input", renderPreview);
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitCapture(); }
  });
  $("#captureForm").addEventListener("submit", e => { e.preventDefault(); submitCapture(); });
  $("#captureExamples").addEventListener("click", e => {
    const example = e.target.closest("button")?.textContent;
    if (!example) return;
    input.value = example;
    renderPreview();
    input.focus();
  });
  $("#todayAgendaButton").addEventListener("click", () => openView("agendaView"));
  $("#waterMore").addEventListener("click", () => changeWater(1));
  $("#waterLess").addEventListener("click", () => changeWater(-1));
  $("#captureMic").addEventListener("click", listen);
  bindYear();
  renderPreview();
  setVisible(isActive());
}
