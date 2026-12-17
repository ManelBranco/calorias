// carUI.js
// Separador Carro: topo com a foto, números, próximos prazos e abastecimentos.
// Tudo construído com DOM/textContent (os textos vêm do utilizador e da sincronização).

import { state, onChange } from "../state.js";
import { currencyFormatter, todayLocal } from "../utils.js";
import { getActiveCar } from "./carState.js";
import { FUELS, EXPENSE_CATEGORIES, pricePerLiter } from "./carModel.js";
import {
  averageConsumption, fuelCostPerKm, currentKm, monthSpend, carReminders,
} from "./carCalc.js";
import { renderExtras, redrawCharts, clearExtras } from "./carExtras.js";
import { getPhoto } from "./photoStore.js";
import { renderPhotoUrl } from "./photoImage.js";
import { onPhotoChange } from "./photoSync.js";
import {
  openCarModal, openCarSwitchModal, openCarPhotoModal, openRefuelModal, openExpenseModal, init as initModals,
} from "./carModals.js";
import {
  el, carTitle, formatKm, formatLiters, formatConsumption, formatPrice, formatDate, formatMonth,
} from "./carFormat.js";
import { icon as makeIcon } from "../icons.js";

const $ = selector => document.querySelector(selector);
const RECENT_REFUELS = 5;
const RECENT_EXPENSES = 5;

let shownCar = null;      // referência de state.car já desenhada
let showAll = false;      // "Ver todos" os abastecimentos
let showAllExpenses = false;
let shownTheme = null;
let heroKey = null;       // carro + desfoque já pedidos ao topo
let heroToken = 0;        // descarta renders de foto que chegam atrasados
let heroUrl = null;       // object URL em uso (revogado a cada render)
let heroCarId = null;
let shownCarId = null;
let hasPhoto = false;

function button(label, className, onClick) {
  const b = el("button", className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

// ---------- Topo (foto) ----------

function setHeroImage(url) {
  const hero = $("#carHero");
  if (heroUrl) URL.revokeObjectURL(heroUrl);
  heroUrl = url;
  hero.style.backgroundImage = url ? `url("${url}")` : "";
  hero.classList.toggle("has-photo", !!url);
  hasPhoto = !!url;
  $("#carPhotoLabel").textContent = hasPhoto ? "Mudar foto" : "Adicionar foto";
}

function setHeroPosition(car) {
  const { focusX, focusY } = car.photoSettings;
  $("#carHero").style.backgroundPosition = `${focusX}% ${focusY}%`;
}

// A imagem (com desfoque, se houver) só se refaz quando o carro ou o desfoque mudam,
// ou quando a foto muda. Um render antigo que chegue depois de um novo é descartado.
async function refreshHeroImage(car, force = false) {
  const key = car ? `${car.id}|${JSON.stringify(car.photoSettings.blur)}` : null;
  if (!force && key === heroKey) return;
  heroKey = key;
  const token = ++heroToken;
  // Outro carro: não deixa ficar a foto do anterior enquanto a nova carrega.
  if (!car || car.id !== heroCarId) setHeroImage(null);
  heroCarId = car ? car.id : null;
  if (!car) return;
  let url = null;
  try {
    const stored = await getPhoto(car.id);
    if (stored) url = await renderPhotoUrl(stored.blob, car.photoSettings);
  } catch (err) {
    console.warn("Não foi possível mostrar a foto do carro:", err?.message);
  }
  if (token !== heroToken) {
    if (url) URL.revokeObjectURL(url);
    return;
  }
  setHeroImage(url);
}

function renderHero(car) {
  $("#carHeroTitle").textContent = carTitle(car);
  $("#carHeroSub").textContent = [car.year, FUELS[car.fuel], car.color].filter(Boolean).join(" · ");
  setHeroPosition(car);
  refreshHeroImage(car);
}

// ---------- Números ----------

function statTile(label, value, unit) {
  const tile = el("div", "car-stat");
  tile.append(el("small", "", label));
  const strong = el("strong", "", value);
  if (unit) strong.append(" ", el("span", "", unit));
  tile.append(strong);
  return tile;
}

function buildStats(car, refuels, expenses) {
  const consumption = averageConsumption(refuels);
  const perKm = fuelCostPerKm(refuels);
  const month = monthSpend(refuels, expenses, todayLocal().slice(0, 7));
  const grid = el("div", "car-stats");
  grid.append(
    statTile("Quilómetros", formatKm(currentKm(car, refuels, expenses))),
    consumption === null ? statTile("Consumo real", "—") : statTile("Consumo real", formatConsumption(consumption), "L/100 km"),
    statTile("Custo por km", perKm === null ? "—" : currencyFormatter.format(perKm)),
    statTile("Gasto este mês", currencyFormatter.format(month.total)),
  );
  return grid;
}

// ---------- Próximos ----------

function reminderText(r) {
  switch (r.kind) {
    case "inspecao":
      return { icon: "wrench", text: r.overdue ? `Inspeção — em atraso desde ${formatDate(r.date)}` : `Inspeção — até ${formatDate(r.date)}` };
    case "iuc":
      return { icon: "receipt", text: `IUC — ${formatMonth(r.date)}` };
    case "seguro":
      return { icon: "shield", text: `Seguro — renova a ${formatDate(r.date)}` };
    default:
      return {
        icon: "droplet",
        text: r.remainingKm >= 0
          ? `Mudança de óleo — faltam ${formatKm(r.remainingKm)} km`
          : `Mudança de óleo — passou há ${formatKm(-r.remainingKm)} km`,
      };
  }
}

function buildReminders(car, refuels, expenses) {
  const section = el("section", "car-section");
  section.append(el("h3", "car-section-title", "Próximos"));
  const reminders = carReminders(car, refuels, expenses, todayLocal());
  if (reminders.length === 0) {
    const box = el("div", "car-rows car-rows-empty");
    box.append(el("p", "car-muted", "Preenche as datas do carro para veres os prazos."));
    box.append(button("Editar carro", "secondary-button", () => openCarModal({ car })));
    section.append(box);
    return section;
  }
  const list = el("ul", "car-rows");
  for (const r of reminders) {
    const { icon, text } = reminderText(r);
    const row = el("li", `car-row${r.overdue ? " warn" : ""}`);
    const label = el("span", "car-row-main");
    label.append(makeIcon(icon, "car-row-icon"), el("span", "car-row-text", text));
    row.append(label);
    if (r.kind === "seguro") {
      const link = el("a", "car-link", "Verificar na ASF");
      link.href = "https://www.asf.com.pt/";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      row.append(link);
    }
    list.append(row);
  }
  section.append(list);
  return section;
}

// ---------- Abastecimentos ----------

const byNewest = (a, b) =>
  b.date.localeCompare(a.date) || String(b.time || "").localeCompare(String(a.time || "")) || b.odometer - a.odometer;

function buildRefuels(refuels) {
  const section = el("section", "car-section");
  section.append(el("h3", "car-section-title", "Abastecimentos"));
  if (refuels.length === 0) {
    const box = el("div", "car-rows car-rows-empty");
    box.append(el("p", "car-muted", "Ainda não há abastecimentos."));
    section.append(box);
    return section;
  }
  const sorted = [...refuels].sort(byNewest);
  const shown = showAll ? sorted : sorted.slice(0, RECENT_REFUELS);
  const list = el("ul", "car-rows");
  for (const r of shown) {
    const li = el("li");
    const row = el("button", "car-row car-row-button");
    row.type = "button";
    row.dataset.key = `refuel-${r.id}`;
    row.addEventListener("click", () => openRefuelModal({ refuel: r }));
    const left = el("span", "car-row-main");
    const when = el("span", "car-refuel-when");
    when.append(el("span", "car-nowrap", `${formatDate(r.date)} · ${formatLiters(r.liters)} L`));
    if (!r.fullTank) when.append(el("span", "car-tag", "parcial"));
    left.append(when);
    const side = el("span", "car-row-side");
    side.append(el("span", "car-nowrap", `${formatPrice(pricePerLiter(r))} €/L`), el("strong", "car-nowrap", currencyFormatter.format(r.total)));
    row.append(left, side);
    li.append(row);
    list.append(li);
  }
  section.append(list);
  if (sorted.length > RECENT_REFUELS) {
    const toggle = button(showAll ? "Ver menos" : `Ver todos (${sorted.length})`, "text-button car-more", () => {
      showAll = !showAll;
      render();
    });
    toggle.dataset.key = "refuel-toggle";
    section.append(toggle);
  }
  return section;
}

// ---------- Despesas ----------

const byNewestExpense = (a, b) => b.date.localeCompare(a.date) || b.amount - a.amount;

function buildExpenses(expenses) {
  const section = el("section", "car-section");
  section.append(el("h3", "car-section-title", "Despesas"));
  const sorted = [...expenses].sort(byNewestExpense);
  if (sorted.length === 0) {
    const box = el("div", "car-rows car-rows-empty");
    box.append(el("p", "car-muted", "Ainda não há despesas."));
    section.append(box);
  } else {
    const shown = showAllExpenses ? sorted : sorted.slice(0, RECENT_EXPENSES);
    const list = el("ul", "car-rows");
    for (const e of shown) {
      const li = el("li");
      const row = el("button", "car-row car-row-button");
      row.type = "button";
      row.dataset.key = `expense-${e.id}`;
      row.addEventListener("click", () => openExpenseModal({ expense: e }));
      const left = el("span", "car-row-main");
      left.append(el("span", "car-nowrap", `${formatDate(e.date)} · ${EXPENSE_CATEGORIES[e.category] || e.category}`));
      const side = el("span", "car-row-side");
      side.append(el("strong", "car-nowrap", currencyFormatter.format(e.amount)));
      row.append(left, side);
      li.append(row);
      list.append(li);
    }
    section.append(list);
    if (sorted.length > RECENT_EXPENSES) {
      const toggle = button(showAllExpenses ? "Ver menos" : `Ver todos (${sorted.length})`, "text-button car-more", () => {
        showAllExpenses = !showAllExpenses;
        render();
      });
      toggle.dataset.key = "expense-toggle";
      section.append(toggle);
    }
  }
  const add = button("+ Despesa", "secondary-button car-more", () => openExpenseModal());
  add.dataset.key = "expense-add";
  section.append(add);
  return section;
}

// ---------- Desenho ----------

function render() {
  const root = $("#carContent");
  if (!root) return;
  shownCar = state.car;
  const car = getActiveCar();
  $("#carEmpty").hidden = !!car;
  $("#carMain").hidden = !car;
  if (!car) {
    refreshHeroImage(null);
    clearExtras();
    root.replaceChildren();
    return;
  }
  if (car.id !== shownCarId) { showAll = false; showAllExpenses = false; }
  shownCarId = car.id;
  const refuels = state.car.refuels.filter(r => r.carId === car.id);
  const expenses = state.car.expenses.filter(e => e.carId === car.id);

  // Mantém o foco no mesmo botão quando a lista é reconstruída.
  const active = document.activeElement;
  const activeKey = active && root.contains(active) ? active.dataset.key : null;

  renderHero(car);
  const cta = button("Registar abastecimento", "primary-button full-width car-cta", () => openRefuelModal({ carId: car.id }));
  cta.prepend(makeIcon("fuel"));
  cta.dataset.key = "car-cta";
  root.replaceChildren(buildStats(car, refuels, expenses), buildReminders(car, refuels, expenses), buildRefuels(refuels), buildExpenses(expenses), ...renderExtras(car, refuels, expenses), cta);

  if (activeKey) root.querySelector(`[data-key="${CSS.escape(activeKey)}"]`)?.focus();
}

// Só redesenha quando o estado do carro muda (não a cada tecla noutros separadores).
function renderIfChanged() {
  if (state.theme !== shownTheme) {
    shownTheme = state.theme;
    redrawCharts();
  }
  if (state.car === shownCar) return;
  render();
}

// Chamado quando o separador fica visível (os prazos dependem do dia de hoje).
export function showCar() {
  render();
}

export function init() {
  if (!$("#carContent")) return;
  initModals();
  $("#carEmptyAddButton").addEventListener("click", () => openCarModal());
  $("#carSwitchButton").addEventListener("click", openCarSwitchModal);
  $("#carEditButton").addEventListener("click", () => {
    const car = getActiveCar();
    if (car) openCarModal({ car });
  });
  $("#carPhotoButton").addEventListener("click", () => {
    const car = getActiveCar();
    if (car) openCarPhotoModal(car.id);
  });
  shownTheme = state.theme;
  onChange(renderIfChanged);
  onPhotoChange(carId => {
    const car = getActiveCar();
    if (car && (!carId || carId === car.id)) refreshHeroImage(car, true);
  });
  render();
}
