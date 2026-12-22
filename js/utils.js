import { locale } from "./i18n.js";

export const currencyFormatter = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", minimumFractionDigits: 2, useGrouping: "always" });
export const numberFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: "always" });
export const decimalFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: "always" });

let toastTimeout;
let toastAction = null;
let toastClose = null;

function endToastClose() {
  const fn = toastClose;
  toastClose = null;
  if (fn) fn();
}

export function parseDecimal(value, fallback = 0) {
  const normalized = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function formatCalories(value) {
  return `${numberFormatter.format(Math.round(value))} kcal`;
}

export function formatGrams(value) {
  return `${decimalFormatter.format(Math.max(0, value))} g`;
}

export function decimalToInput(value) {
  return String(Math.round(Number(value || 0) * 100) / 100).replace(".", ",");
}

// Escapa texto para poder ser usado dentro de HTML gerado por template strings.
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ---------- Datas ----------
// Todas as datas do diário são strings "YYYY-MM-DD" no fuso horário LOCAL.
// Nunca usar toISOString() para isto: devolve a data em UTC e, em Portugal
// no verão, entre a meia-noite e a 1h ainda dá o dia anterior.

export function toLocalDateString(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayLocal() {
  return toLocalDateString(new Date());
}

// "YYYY-MM-DD" -> Date à meia-noite local (new Date("YYYY-MM-DD") seria UTC).
export function parseLocalDate(dateStr) {
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateStr, days) {
  const date = parseLocalDate(dateStr);
  date.setDate(date.getDate() + days);
  return toLocalDateString(date);
}

export function getDatesForLast7Days(referenceDateStr) {
  const dates = [];
  for (let i = 6; i >= 0; i--) dates.push(addDays(referenceDateStr, -i));
  return dates;
}

// ---------- Toast ----------

function hideToast() {
  const toast = document.querySelector("#toast");
  clearTimeout(toastTimeout);
  toastAction = null;
  toast?.classList.remove("show");
  endToastClose();
}

// options.actionLabel + options.onAction mostram um botão (ex.: "Anular").
// options.onClose corre quando o toast termina sem a ação (expira, é substituído ou fechado).
export function showToast(message, options = {}) {
  const toast = document.querySelector("#toast");
  if (!toast) return;
  clearTimeout(toastTimeout);
  endToastClose(); // um toast novo termina o anterior sem ação
  toast.textContent = message;
  toastAction = null;
  toastClose = typeof options.onClose === "function" ? options.onClose : null;

  if (options.actionLabel && typeof options.onAction === "function") {
    toastAction = options.onAction;
    const actionButton = document.createElement("button");
    actionButton.type = "button";
    actionButton.className = "toast-action";
    actionButton.textContent = options.actionLabel;
    toast.append(" ", actionButton);
  }

  toast.classList.add("show");
  toastTimeout = setTimeout(hideToast, toastAction ? 6000 : 4000);
}

export function initToast() {
  const toast = document.querySelector("#toast");
  toast?.addEventListener("click", e => {
    const action = e.target.closest(".toast-action") ? toastAction : null;
    if (action) toastClose = null; // "Anular": não executa o onClose
    hideToast();
    if (action) action();
  });
}

