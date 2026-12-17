// moneyModel.js
// Modelo do separador Dinheiro: categorias, normalização e mapeamento para o Supabase.
// Sem imports, para poder ser testado com node --test.

export const EXPENSE_CATEGORIES = [
  { id: "alimentacao", label: "Alimentação", icon: "shopping-cart" },
  { id: "casa", label: "Casa", icon: "house" },
  { id: "transportes", label: "Transportes", icon: "bus" },
  { id: "lazer", label: "Lazer", icon: "party-popper" },
  { id: "saude", label: "Saúde", icon: "pill" },
  { id: "estudos", label: "Estudos", icon: "book-open" },
  { id: "compras", label: "Compras", icon: "shopping-bag" },
  { id: "outros", label: "Outros", icon: "package" },
];

export const INCOME_CATEGORIES = [
  { id: "salario", label: "Salário/Mesada", icon: "briefcase" },
  { id: "bolsa", label: "Bolsa", icon: "graduation-cap" },
  { id: "outros_receita", label: "Outros", icon: "plus" },
];

const MAX_AMOUNT = 1000000;

function genId() {
  return globalThis.crypto.randomUUID();
}

function cleanId(v) {
  return typeof v === "string" && v.trim() ? v : genId();
}

function validDate(v) {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// Aceita número ou texto (com vírgula decimal); devolve null se não for finito.
function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") {
    const s = v.trim().replace(",", ".");
    if (s === "") return null;
    v = Number(s);
  }
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Arredonda a 2 casas e exige min <= valor <= MAX_AMOUNT.
function amountIn(v, min) {
  const n = num(v);
  if (n === null) return null;
  const r = round2(n);
  return r >= min && r <= MAX_AMOUNT ? r : null;
}

// Valor > 0 (>= 0,01 depois de arredondar), usado também por addToGoal.
export function parseMoneyAmount(v) {
  return amountIn(v, 0.01);
}

function intIn(v, min, max) {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const hasCategory = (list, id) => typeof id === "string" && list.some(c => c.id === id);

export function normalizeTransaction(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.kind !== "expense" && raw.kind !== "income") return null;
  const list = raw.kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  if (!hasCategory(list, raw.category)) return null;
  const amount = parseMoneyAmount(raw.amount);
  const date = validDate(raw.date);
  if (amount === null || !date) return null;
  let note = null;
  if (raw.note !== null && raw.note !== undefined) {
    if (typeof raw.note !== "string") return null;
    const t = raw.note.trim();
    if (t.length > 200) return null;
    note = t || null;
  }
  return { id: cleanId(raw.id), kind: raw.kind, amount, category: raw.category, date, note };
}

export function normalizeBudget(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!hasCategory(EXPENSE_CATEGORIES, raw.category)) return null;
  const limit = parseMoneyAmount(raw.limit);
  if (limit === null) return null;
  return { category: raw.category, limit };
}

export function normalizeGoal(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.name !== "string") return null;
  const name = raw.name.trim();
  if (name.length < 1 || name.length > 40) return null;
  const target = parseMoneyAmount(raw.target);
  const saved = amountIn(raw.saved ?? 0, 0);
  if (target === null || saved === null) return null;
  return {
    id: cleanId(raw.id),
    name,
    target,
    saved,
    deadline: validDate(raw.deadline),
    position: intIn(raw.position, -1000000, 1000000) ?? 0,
  };
}

// ---------- Supabase ----------
export function transactionToRow(t, userId) {
  return {
    id: t.id,
    user_id: userId,
    kind: t.kind,
    amount: t.amount,
    category: t.category,
    tx_date: t.date,
    note: t.note ?? null,
  };
}

export function rowToTransaction(row) {
  return normalizeTransaction({
    id: row.id, kind: row.kind, amount: row.amount, category: row.category, date: row.tx_date, note: row.note,
  });
}

export function budgetToRow(b, userId) {
  return { user_id: userId, category: b.category, monthly_limit: b.limit };
}

export function rowToBudget(row) {
  return normalizeBudget({ category: row.category, limit: row.monthly_limit });
}

export function goalToRow(g, userId) {
  return {
    id: g.id,
    user_id: userId,
    name: g.name,
    target: g.target,
    saved: g.saved,
    deadline: g.deadline ?? null,
    position: g.position ?? 0,
  };
}

export function rowToGoal(row) {
  return normalizeGoal({
    id: row.id, name: row.name, target: row.target, saved: row.saved, deadline: row.deadline, position: row.position,
  });
}
