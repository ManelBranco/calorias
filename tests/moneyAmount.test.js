import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmountText, parseMoneyText } from "../js/money/moneyAmount.js";

test("parseAmountText: decimais e milhares", () => {
  assert.equal(parseAmountText("12,5"), 12.5);
  assert.equal(parseAmountText("12.5"), 12.5);
  assert.equal(parseAmountText("1.000"), 1000);
  assert.equal(parseAmountText("1.000,50"), 1000.5);
  assert.equal(parseAmountText("1.000.000"), 1000000);
  assert.equal(parseAmountText(" 7 "), 7);
});

test("parseAmountText: rejeita lixo", () => {
  for (const t of ["", "abc", "12abc", "1,000.50", "1,2,3", "-5", "1..0"]) assert.ok(Number.isNaN(parseAmountText(t)), t);
});

test("parseMoneyText: usa a regra do modelo", () => {
  assert.equal(parseMoneyText("0,004"), NaN);
  assert.equal(parseMoneyText("0"), NaN);
  assert.equal(parseMoneyText("0,01"), 0.01);
  assert.equal(parseMoneyText("1.000.001"), NaN);
  assert.equal(parseMoneyText("12,345"), 12.35);
});
