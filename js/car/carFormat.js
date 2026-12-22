// carFormat.js
// Pequenos auxiliares de DOM e formatação do separador Carro.
import { locale } from "../i18n.js";


export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Agrupa sempre os milhares ("1 690"): o pt-PT não agrupa números de 4 algarismos.
const kmFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: "always" });
export const formatKm = n => kmFormatter.format(n);

export const formatLiters = n => new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: "always" }).format(n);
export const formatConsumption = n => new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: "always" }).format(n);
export const formatPrice = n => new Intl.NumberFormat(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);

const dateFormatter = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" });
const monthFormatter = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });

// "YYYY-MM-DD" -> "dd/mm/aaaa" (sem passar por UTC).
export function formatDate(dateStr) {
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  return dateFormatter.format(new Date(y, m - 1, d));
}

// "YYYY-MM-DD" -> "maio de 2027"
export function formatMonth(dateStr) {
  const [y, m] = String(dateStr).slice(0, 10).split("-").map(Number);
  return monthFormatter.format(new Date(y, m - 1, 1));
}

export const carTitle = car => `${car.make} ${car.model}`;
