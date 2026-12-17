// moneyFormat.js
// Auxiliares do separador Dinheiro (o DOM e as datas vêm do Carro, sem copiar).

import { currencyFormatter } from "../utils.js";
import { el, formatDate, formatMonth } from "../car/carFormat.js";

export { el, formatDate };
export { parseAmountText, parseMoneyText } from "./moneyAmount.js";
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

export const amountToInput = n => String(n).replace(".", ",");

// Data a sugerir ao juntar um movimento: hoje no mês atual, senão o dia 1 do mês mostrado.
export function defaultDateFor(ym, today) {
  return ym === today.slice(0, 7) ? today : `${ym}-01`;
}
