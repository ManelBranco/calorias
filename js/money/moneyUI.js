// moneyUI.js
// Separador Dinheiro: mês, número principal, Entrou/Saiu, objetivos e movimentos.
// Tudo construído com DOM/textContent (os textos vêm do utilizador e da sincronização).

import { state, onChange } from "../state.js";
import { showToast, todayLocal } from "../utils.js";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "./moneyModel.js";
import { autoExpenses, monthSummary, byCategory, paceSeries, lastMonths, goalProgress } from "./moneyCalc.js";
import { setMoneyMonth, setAutoSource, addToGoal } from "./moneyState.js";
import { openTransactionModal, openBudgetModal, openGoalModal, init as initModals } from "./moneyModals.js";
import { renderMoneyCharts } from "./moneyCharts.js";
import { el, eur, formatDate, monthLabel, shiftMonth, parseMoneyText } from "./moneyFormat.js";
import { icon as makeIcon } from "../icons.js";
import { t } from "../i18n.js";

const $ = selector => document.querySelector(selector);

let shown = null;          // referências já desenhadas
let categoryFilter = null; // categoria escolhida no gráfico
let addingGoalId = null;   // objetivo com o formulário "+ Adicionar" aberto

const CATEGORIES = new Map([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map(c => [c.id, c]));
const AUTO_LABELS = {
  diary: { icon: "utensils", text: "Alimentação do Diário", view: "diaryView" },
  car: { icon: "car", text: "Carro", view: "carView" },
};

function button(label, className, onClick) {
  const b = el("button", className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function autoFlags() {
  const s = state.agenda.settings;
  return { diary: s.moneyAutoDiary !== false, car: s.moneyAutoCar !== false };
}

// Filtro da lista de movimentos pela categoria tocada no gráfico (só no ecrã).
function setCategoryFilter(category) {
  categoryFilter = category;
  render();
}

// ---------- Topo ----------

function renderHeader(ym, summary, pace, isFuture) {
  const monthEl = $("#moneyMonthLabel");
  monthEl.textContent = monthLabel(ym);
  monthEl.classList.toggle("is-current", ym === todayLocal().slice(0, 7));
  const big = $("#moneyBig");
  const negative = summary.balance < 0;
  big.className = `money-big${negative ? " warn" : ""}`;
  big.replaceChildren();
  if (negative) {
    big.append(makeIcon("triangle-alert"), `Gastaste mais ${eur(-summary.balance)} do que recebeste`);
  } else {
    big.textContent = `Sobram ${eur(summary.balance)}`;
  }
  const line = $("#moneyPace");
  // Mês futuro: ainda não há ritmo para comparar, por isso a linha some.
  if (isFuture) { line.hidden = true; return; }
  if (pace.diff === null) {
    line.hidden = false;
    line.className = "money-pace";
    line.textContent = "Define um orçamento para veres se estás dentro do ritmo.";
    return;
  }
  line.hidden = false;
  const over = pace.diff > 0;
  line.className = `money-pace${over ? " warn" : ""}`;
  line.replaceChildren();
  if (pace.diff === 0) line.textContent = "Estás exatamente no ritmo do orçamento";
  else if (over) line.append(makeIcon("triangle-alert"), `Estás ${eur(pace.diff)} acima do ritmo do orçamento`);
  else line.append(makeIcon("check"), `Estás ${eur(-pace.diff)} abaixo do ritmo do orçamento`);
}

function tile(label, value, kind) {
  const t = el("div", `car-stat money-tile ${kind}`);
  t.append(el("small", "", label), el("strong", "", value));
  return t;
}

// ---------- Objetivos ----------

function buildAddForm(goal) {
  const form = el("form", "money-goal-add");
  form.noValidate = true;
  const label = el("label", "", "Valor a juntar (€)");
  const input = el("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.placeholder = "0,00";
  input.autocomplete = "off";
  input.dataset.key = `goal-add-input-${goal.id}`;
  label.append(input);
  const error = el("p", "entry-error");
  error.setAttribute("role", "alert");
  const actions = el("div", "money-goal-add-actions");
  const save = el("button", "primary-button", "Juntar");
  save.type = "submit";
  actions.append(save, button("Cancelar", "text-button", () => { addingGoalId = null; renderGoals(); }));
  form.append(label, error, actions);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const n = parseMoneyText(input.value);
    const fail = msg => { error.textContent = msg; input.setAttribute("aria-invalid", "true"); input.focus(); };
    if (Number.isNaN(n)) return fail("O valor tem de ser maior que 0 e até 1 000 000 €.");
    const current = state.money.goals.find(g => g.id === goal.id);
    if (!current) { addingGoalId = null; showToast("Este objetivo já não existe."); return renderGoals(); }
    if (current.saved + n > 1000000) return fail("Não dá para juntar tanto: o total poupado não pode passar 1 000 000 €.");
    try {
      addToGoal(goal.id, n);
    } catch {
      return fail("Não foi possível juntar. Confirma o valor.");
    }
    addingGoalId = null;
    showToast("Valor juntado ao objetivo.");
    renderGoals();
    document.querySelector(`[data-key="goal-add-${CSS.escape(goal.id)}"]`)?.focus();
  });
  return form;
}

function buildGoal(goal) {
  const { pct, remaining } = goalProgress(goal);
  const today = todayLocal();
  const card = el("article", "card money-goal");
  const head = el("div", "money-goal-head");
  head.append(el("strong", "money-goal-name", goal.name), button("Editar", "text-button", () => openGoalModal({ goal })));
  head.lastChild.dataset.key = `goal-edit-${goal.id}`;
  const bar = el("div", "money-bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(Math.round(pct)));
  bar.setAttribute("aria-label", `${goal.name}: ${Math.round(pct)}%`);
  const fill = el("span", "money-bar-fill");
  fill.style.width = `${pct}%`;
  bar.append(fill);
  const done = remaining === 0;
  const parts = [t("{0} de {1} · {2}%", eur(goal.saved), eur(goal.target), Math.round(pct))];
  card.append(head, bar, el("p", "money-goal-text", parts[0]));
  const late = !done && goal.deadline && goal.deadline < today;
  const status = [done ? "Objetivo atingido" : `Faltam ${eur(remaining)}`];
  if (goal.deadline) status.push(late ? `prazo passou (${formatDate(goal.deadline)})` : `até ${formatDate(goal.deadline)}`);
  const statusEl = el("p", `money-goal-text${late ? " warn" : ""}`);
  if (done) statusEl.append(makeIcon("check"));
  else if (late) statusEl.append(makeIcon("triangle-alert"));
  statusEl.append(status.join(" · "));
  card.append(statusEl);
  if (addingGoalId === goal.id) {
    card.append(buildAddForm(goal));
  } else {
    const add = button("+ Adicionar", "secondary-button", () => { addingGoalId = goal.id; renderGoals(); $(`[data-key="goal-add-input-${CSS.escape(goal.id)}"]`)?.focus(); });
    add.dataset.key = `goal-add-${goal.id}`;
    card.append(add);
  }
  return card;
}

function renderGoals() {
  const root = $("#moneyGoals");
  const active = document.activeElement;
  const activeKey = active && root.contains(active) ? active.dataset.key : null;
  const goals = [...state.money.goals].sort((a, b) => a.position - b.position);
  if (goals.length === 0) {
    const box = el("div", "car-rows car-rows-empty");
    box.append(el("p", "car-muted", "Ainda não tens objetivos. Cria um para poupares para algo (uma viagem, um telemóvel...)."));
    root.replaceChildren(box);
    return;
  }
  root.replaceChildren(...goals.map(buildGoal));
  if (activeKey) root.querySelector(`[data-key="${CSS.escape(activeKey)}"]`)?.focus();
}

// ---------- Movimentos ----------

function dayHeading(date) {
  return date === todayLocal() ? `Hoje · ${formatDate(date)}` : formatDate(date);
}

function manualRow(tx) {
  const cat = CATEGORIES.get(tx.category);
  const li = el("li");
  const row = el("button", "car-row car-row-button");
  row.type = "button";
  row.dataset.key = `tx-${tx.id}`;
  row.addEventListener("click", () => openTransactionModal({ tx }));
  const main = el("span", "car-row-main");
  const icon = makeIcon(cat?.icon ?? "package", "car-row-icon");
  const text = el("span", "car-row-text", cat?.label ?? tx.category);
  if (tx.note) text.append(el("small", "money-note", tx.note));
  main.append(icon, text);
  const side = el("span", "car-row-side");
  const income = tx.kind === "income";
  side.append(el("strong", `car-nowrap${income ? " money-in" : ""}`, `${income ? "+" : "−"}${eur(tx.amount)}`));
  row.append(main, side);
  li.append(row);
  return li;
}

function autoRow(a) {
  const info = AUTO_LABELS[a.source];
  const li = el("li");
  const row = el("button", "car-row car-row-button");
  row.type = "button";
  row.dataset.key = `auto-${a.source}-${a.date}`;
  row.setAttribute("aria-label", `${info.text}, automático, ${eur(a.amount)}. Abrir o separador de origem.`);
  row.addEventListener("click", () => document.querySelector(`[data-view="${info.view}"]`)?.click());
  const main = el("span", "car-row-main");
  const icon = makeIcon(info.icon, "car-row-icon");
  const text = el("span", "car-row-text", info.text);
  text.append(el("small", "money-note", "Automático"));
  main.append(icon, text);
  const side = el("span", "car-row-side");
  side.append(el("strong", "car-nowrap", `−${eur(a.amount)}`));
  row.append(main, side);
  li.append(row);
  return li;
}

function renderTransactions(ym, autoList) {
  const root = $("#moneyTxList");
  const only = categoryFilter;
  let note = $("#moneyFilterNote");
  if (!note) {
    note = el("p", "money-filter-note");
    note.id = "moneyFilterNote";
    root.before(note);
  }
  note.hidden = !only;
  note.replaceChildren();
  if (only) {
    note.append(`A mostrar: ${CATEGORIES.get(only)?.label ?? only} · `, button("Mostrar tudo", "text-button", () => setCategoryFilter(null)));
    note.lastChild.dataset.key = "filter-clear";
  }
  const manual = state.money.transactions.filter(t => t.date.slice(0, 7) === ym && (!only || t.category === only));
  if (only) autoList = autoList.filter(a => a.category === only);
  const days = new Map();
  const bucket = date => { if (!days.has(date)) days.set(date, { manual: [], auto: [] }); return days.get(date); };
  manual.forEach(t => bucket(t.date).manual.push(t));
  autoList.forEach(a => bucket(a.date).auto.push(a));
  if (days.size === 0) {
    const box = el("div", "car-rows car-rows-empty");
    box.append(el("p", "car-muted", only
      ? "Não há movimentos desta categoria neste mês."
      : "Ainda não há movimentos neste mês. Toca em \"+ Despesa\" ou \"+ Receita\" para começar."));
    root.replaceChildren(box);
    return;
  }
  const sections = [...days.keys()].sort().reverse().map(date => {
    const { manual: m, auto } = days.get(date);
    const section = el("section", "money-day");
    section.append(el("h4", "money-day-title", dayHeading(date)));
    const list = el("ul", "car-rows");
    [...auto].sort((a, b) => a.source.localeCompare(b.source)).forEach(a => list.append(autoRow(a)));
    [...m].sort((a, b) => b.amount - a.amount).forEach(t => list.append(manualRow(t)));
    section.append(list);
    return section;
  });
  root.replaceChildren(...sections);
}

// ---------- Desenho ----------

function render() {
  if (!$("#moneyView")) return;
  shown = [state.money, state.items, state.car, state.agenda.settings];
  const ym = state.money.month;
  const today = todayLocal();
  const auto = autoFlags();
  const autoList = autoExpenses({
    items: state.items, refuels: state.car.refuels, carExpenses: state.car.expenses, auto,
  }, ym);
  const { transactions, budgets } = state.money;
  const summary = monthSummary(transactions, autoList, ym);
  const pace = paceSeries(transactions, autoList, budgets, ym, today);
  const isFuture = ym > today.slice(0, 7);

  renderHeader(ym, summary, pace, isFuture);
  $("#moneyTiles").replaceChildren(tile("Entrou", eur(summary.income), "in"), tile("Saiu", eur(summary.expense), "out"));
  $("#moneyAutoDiary").checked = auto.diary;
  $("#moneyAutoCar").checked = auto.car;

  const active = document.activeElement;
  const activeKey = active && $("#moneyTxList").contains(active) ? active.dataset.key : null;
  const categories = byCategory(transactions, autoList, budgets, ym);
  if (categoryFilter && !categories.some(c => c.category === categoryFilter)) categoryFilter = null;
  renderTransactions(ym, autoList);
  if (activeKey) $("#moneyTxList").querySelector(`[data-key="${CSS.escape(activeKey)}"]`)?.focus();
  renderGoals();
  renderMoneyCharts($("#moneyCharts"), {
    ym, today, isFuture, summary, pace, budgets,
    categories, selected: categoryFilter, onSelect: setCategoryFilter,
    months: lastMonths(transactions, autoList, ym, 6),
  });
}

function renderIfChanged() {
  if (!$("#moneyView").classList.contains("active")) return;
  if (shown && shown[0] === state.money && shown[1] === state.items && shown[2] === state.car && shown[3] === state.agenda.settings) return;
  render();
}

// Chamado quando o separador fica visível (o "hoje" pode ter mudado).
export function showMoney() {
  render();
}

function changeMonth(delta) {
  categoryFilter = null;
  setMoneyMonth(shiftMonth(state.money.month, delta));
  render();
}

export function init() {
  if (!$("#moneyView")) return;
  initModals();
  $("#moneyPrevMonth").addEventListener("click", () => changeMonth(-1));
  $("#moneyNextMonth").addEventListener("click", () => changeMonth(1));
  $("#moneyAddExpenseButton").addEventListener("click", () => openTransactionModal({ kind: "expense" }));
  $("#moneyAddIncomeButton").addEventListener("click", () => openTransactionModal({ kind: "income" }));
  $("#moneyBudgetButton").addEventListener("click", openBudgetModal);
  $("#moneyAddGoalButton").addEventListener("click", () => openGoalModal());
  $("#moneyAutoDiary").addEventListener("change", e => setAutoSource("diary", e.target.checked));
  $("#moneyAutoCar").addEventListener("change", e => setAutoSource("car", e.target.checked));
  onChange(renderIfChanged);
}
