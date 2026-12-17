// moneyAmount.js
// Leitura de valores escritos à mão (sem DOM, testável com node --test).

import { parseMoneyAmount } from "./moneyModel.js";

// Texto -> número. Aceita vírgula decimal e pontos como separador de milhares:
// "12,5" e "12.5" = 12,5; "1.000" = 1000; "1.000,50" = 1000,5. NaN se não der.
export function parseAmountText(text) {
  let s = String(text ?? "").trim().replace(/\s/g, "");
  if (s.includes(".") && s.includes(",")) {
    if (!/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) return NaN;
    s = s.replace(/\./g, "");
  } else if (/^[1-9]\d*\.\d{3}$/.test(s) && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  } else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) return NaN;
  return Number(s.replace(",", "."));
}

// Valor de dinheiro válido para o modelo (>= 0,01 depois de arredondar, até 1 000 000).
// NaN se não for válido, para as janelas mostrarem todas a mesma mensagem.
export function parseMoneyText(text) {
  const n = parseAmountText(text);
  if (Number.isNaN(n)) return NaN;
  const v = parseMoneyAmount(n);
  return v === null ? NaN : v;
}
