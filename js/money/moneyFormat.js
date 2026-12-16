// moneyFormat.js
// Auxiliares do separador Dinheiro (o DOM e as datas vêm do Carro, sem copiar).

import { currencyFormatter } from "../utils.js";
import { el, formatDate, formatMonth } from "../car/carFormat.js";

export { el, formatDate };
export const eur = n => currencyFormatter.format(n);

// "2027-03" -> "Março de 2027"
export function monthLabel(ym) {
  const text = formatMonth(`${ym}-01`);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Texto -> número (aceita vírgula). Devolve NaN se estiver vazio ou mal escrito.
export function parseAmountText(text) {
  const s = String(text ?? "").trim().replace(/\s/g, "");
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) return NaN;
  return Number(s.replace(",", "."));
}

export const amountToInput = n => String(n).replace(".", ",");
