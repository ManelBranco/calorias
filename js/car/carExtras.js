// carExtras.js
// Separador Carro: calculadora de viagem (cartão inline) e gráficos.
// Os dois blocos são criados uma só vez e reaproveitados pelos renders, para a
// viagem não perder o que o utilizador está a escrever.

import { currencyFormatter, parseDecimal, todayLocal } from "../utils.js";
import { averageConsumption, consumptionSegments, monthlySpendSeries, tripCost } from "./carCalc.js";
import { el, formatConsumption } from "./carFormat.js";
import { locale } from "../i18n.js";

const $ = selector => document.querySelector(selector);
const litersFormatter = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: "always" });
const priceInputFormatter = new Intl.NumberFormat(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });
const monthLabel = new Intl.DateTimeFormat(locale, { month: "short" });
const dayLabel = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" });

// ---------- Viagem ----------

let tripCard = null;
let tripCarId = null;
let tripInputs = null;
let tripResult = null;
let tripError = null;

function field(label, id, attrs) {
  const wrap = el("label");
  wrap.append(label);
  const input = el("input");
  input.id = id;
  input.type = "text";
  input.dataset.key = id;
  Object.entries(attrs).forEach(([k, v]) => input.setAttribute(k, v));
  input.addEventListener("input", updateTrip);
  wrap.append(input);
  return { wrap, input };
}

function readNumber(input) {
  const raw = input.value.trim();
  return raw === "" ? NaN : parseDecimal(raw, NaN);
}

function updateTrip() {
  const { km, l100, price, tolls, people } = tripInputs;
  const values = {
    km: readNumber(km),
    l100: readNumber(l100),
    pricePerLiter: readNumber(price),
    tolls: tolls.value.trim() === "" ? 0 : readNumber(tolls),
    people: people.value.trim() === "" ? 1 : readNumber(people),
  };
  let message = "";
  if (!(values.km > 0)) message = "Indica os quilómetros da viagem.";
  else if (!(values.l100 > 0)) message = "Indica o consumo (L/100 km).";
  else if (!(values.pricePerLiter > 0)) message = "Indica o preço por litro.";
  else if (!(values.tolls >= 0)) message = "As portagens têm de ser 0 ou mais.";
  else if (!Number.isInteger(values.people) || values.people < 1 || values.people > 99) message = "As pessoas têm de ser um número inteiro (1 ou mais).";
  const result = message ? null : tripCost(values);
  tripError.textContent = message;
  tripError.hidden = !message;
  tripResult.textContent = result
    ? `${litersFormatter.format(result.liters)} L · ${currencyFormatter.format(result.total)} · ${currencyFormatter.format(result.perPerson)} por pessoa`
    : "—";
}

function buildTripCard() {
  const section = el("section", "car-section");
  section.append(el("h3", "car-section-title", "Viagem"));
  const card = el("div", "car-trip");
  const km = field("Quilómetros", "tripKmInput", { inputmode: "decimal", placeholder: "0" });
  const l100 = field("Consumo (L/100 km)", "tripConsumptionInput", { inputmode: "decimal" });
  const price = field("€/L", "tripPriceInput", { inputmode: "decimal", placeholder: "0,000" });
  const tolls = field("Portagens (€)", "tripTollsInput", { inputmode: "decimal", placeholder: "0,00" });
  const people = field("Pessoas", "tripPeopleInput", { inputmode: "numeric" });
  tripInputs = { km: km.input, l100: l100.input, price: price.input, tolls: tolls.input, people: people.input };
  const grid = el("div", "car-trip-grid");
  grid.append(km.wrap, l100.wrap, price.wrap, tolls.wrap, people.wrap);
  tripError = el("p", "car-warning");
  tripError.setAttribute("role", "status");
  tripError.hidden = true;
  tripResult = el("p", "car-trip-result", "—");
  tripResult.setAttribute("aria-live", "polite");
  const link = el("a", "car-link", "Ver preços na DGEG");
  link.href = "https://precoscombustiveis.dgeg.gov.pt/";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  card.append(grid, tripError, tripResult, link);
  section.append(card);
  return section;
}

const latestRefuel = refuels => [...refuels].sort((a, b) =>
  b.date.localeCompare(a.date) || String(b.time || "").localeCompare(String(a.time || "")))[0];

// Valores iniciais só quando o carro mostrado muda (nunca enquanto se escreve).
function seedTrip(car, refuels) {
  if (tripCarId === car.id) return;
  tripCarId = car.id;
  const avg = averageConsumption(refuels);
  const last = latestRefuel(refuels);
  tripInputs.km.value = "";
  tripInputs.l100.value = formatConsumption(avg === null ? 6.5 : Math.round(avg * 10) / 10);
  tripInputs.price.value = last && last.liters > 0 ? priceInputFormatter.format(last.total / last.liters).replace(".", ",") : "";
  tripInputs.tolls.value = "";
  tripInputs.people.value = "1";
  updateTrip();
}

// ---------- Gráficos ----------

let chartsSection = null;
let chartsEmpty = null;
let spendBox = null;
let consumptionBox = null;
let consumptionNote = null;
let spendChart = null;
let consumptionChart = null;
let lastData = null;

function buildChartsSection() {
  const section = el("section", "car-section");
  section.append(el("h3", "car-section-title", "Gráficos"));
  chartsEmpty = el("p", "car-muted", "Regista abastecimentos para veres os gráficos.");
  const spendTitle = el("h4", "car-chart-title", "Gastos por mês");
  const spendCanvas = el("canvas");
  spendCanvas.setAttribute("role", "img");
  spendCanvas.setAttribute("aria-label", "Gastos por mês: combustível e outras despesas, últimos 12 meses");
  spendBox = el("div", "chart-box car-chart");
  const spendWrap = el("div", "car-chart-canvas");
  spendWrap.append(spendCanvas);
  spendBox.append(spendTitle, spendWrap);
  const consTitle = el("h4", "car-chart-title", "Consumo por depósito");
  const consCanvas = el("canvas");
  consCanvas.setAttribute("role", "img");
  consCanvas.setAttribute("aria-label", "Consumo por depósito em L/100 km");
  consumptionNote = el("p", "car-muted", "—");
  consumptionBox = el("div", "chart-box car-chart");
  const consWrap = el("div", "car-chart-canvas");
  consWrap.append(consCanvas);
  consumptionBox.append(consTitle, consWrap, consumptionNote);
  section.append(chartsEmpty, spendBox, consumptionBox);
  return section;
}

function destroyCharts() {
  spendChart?.destroy();
  consumptionChart?.destroy();
  spendChart = consumptionChart = null;
}

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function shortMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return `${monthLabel.format(new Date(y, m - 1, 1)).replace(".", "")} ${String(y).slice(2)}`;
}

function drawCharts() {
  destroyCharts();
  if (!lastData || typeof Chart === "undefined") return;
  const view = $("#carView");
  if (!view || !view.classList.contains("active")) return;
  const { refuels, expenses } = lastData;
  const empty = refuels.length === 0 && expenses.length === 0;
  chartsEmpty.hidden = !empty;
  spendBox.hidden = empty;
  consumptionBox.hidden = empty;
  if (empty) return;

  const primary = cssVar("--primary");
  const amber = cssVar("--amber");
  const muted = cssVar("--muted");
  const border = cssVar("--border");
  const text = cssVar("--text");
  const axis = { ticks: { color: muted }, grid: { color: border }, border: { color: border } };

  const series = monthlySpendSeries(refuels, expenses, todayLocal().slice(0, 7), 12);
  spendChart = new Chart(spendBox.querySelector("canvas"), {
    type: "bar",
    data: {
      labels: series.map(s => shortMonth(s.ym)),
      datasets: [
        { label: "Combustível", data: series.map(s => s.fuel), backgroundColor: primary, stack: "gasto" },
        { label: "Outras despesas", data: series.map(s => s.other), backgroundColor: amber, stack: "gasto" },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { labels: { color: text } },
        tooltip: { callbacks: { label: c => `${c.dataset.label}: ${currencyFormatter.format(c.parsed.y)}` } },
      },
      scales: {
        x: { ...axis, stacked: true, grid: { display: false } },
        y: { ...axis, stacked: true, beginAtZero: true, ticks: { color: muted, callback: v => currencyFormatter.format(v) } },
      },
    },
  });

  const segments = consumptionSegments(refuels).sort((a, b) => a.date.localeCompare(b.date));
  consumptionNote.hidden = segments.length > 0;
  consumptionBox.querySelector(".car-chart-canvas").hidden = segments.length === 0;
  if (segments.length === 0) return;
  consumptionChart = new Chart(consumptionBox.querySelector("canvas"), {
    type: "line",
    data: {
      labels: segments.map(s => {
        const [y, m, d] = s.date.split("-").map(Number);
        return dayLabel.format(new Date(y, m - 1, d));
      }),
      datasets: [{
        label: "L/100 km",
        data: segments.map(s => Math.round(s.l100 * 10) / 10),
        borderColor: primary,
        backgroundColor: primary,
        tension: 0.25,
        pointRadius: 3,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: c => `${formatConsumption(c.parsed.y)} L/100 km` } },
      },
      scales: { x: { ...axis, grid: { display: false } }, y: { ...axis } },
    },
  });
}

// ---------- API ----------

// Devolve os blocos a juntar ao fim da página (os mesmos nós de cada vez).
export function renderExtras(car, refuels = [], expenses = []) {
  if (!tripCard) {
    tripCard = buildTripCard();
    chartsSection = buildChartsSection();
  }
  seedTrip(car, refuels);
  lastData = { refuels, expenses };
  drawCharts();
  return [tripCard, chartsSection];
}

// Tema mudou ou o separador ficou visível: volta a desenhar com as cores atuais.
export function redrawCharts() {
  drawCharts();
}

export function clearExtras() {
  lastData = null;
  destroyCharts();
}
