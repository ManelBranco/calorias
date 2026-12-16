// carCalc.js
// Cálculos puros do separador Carro. Datas em "YYYY-MM-DD" (locais); sem imports.

const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s) => [+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)];
const daysIn = (y, m) => new Date(y, m, 0).getDate(); // m = 1..12

// Mesmo dia/mês noutro ano; 29/02 em ano não bissexto cai em 28/02.
function anniversary(dateStr, year) {
  const [, m, d] = parts(dateStr);
  return ymd(year, m, Math.min(d, daysIn(year, m)));
}

function minusMonths(dateStr, months) {
  const [y, m, d] = parts(dateStr);
  const idx = y * 12 + (m - 1) - months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return ymd(ny, nm, Math.min(d, daysIn(ny, nm)));
}

// ---------- Consumo ----------
export function consumptionSegments(refuels) {
  const sorted = [...(refuels || [])]
    .filter((r) => r && r.odometer >= 0 && r.liters > 0)
    .sort((a, b) => a.odometer - b.odometer || String(a.date).localeCompare(String(b.date)));
  const segments = [];
  let baseOdo = null;
  let liters = 0;
  let cost = 0;
  for (const r of sorted) {
    liters += r.liters;
    cost += r.total || 0;
    if (!r.fullTank) continue;
    if (baseOdo !== null) {
      const km = r.odometer - baseOdo;
      if (km > 0 && liters > 0) {
        segments.push({ date: r.date, km, liters, cost, l100: (liters / km) * 100 });
      }
    }
    baseOdo = r.odometer;
    liters = 0;
    cost = 0;
  }
  return segments;
}

export function averageConsumption(refuels) {
  const segs = consumptionSegments(refuels);
  const km = segs.reduce((s, x) => s + x.km, 0);
  if (!segs.length || km <= 0) return null;
  return (segs.reduce((s, x) => s + x.liters, 0) / km) * 100;
}

export function fuelCostPerKm(refuels) {
  const segs = consumptionSegments(refuels);
  const km = segs.reduce((s, x) => s + x.km, 0);
  if (!segs.length || km <= 0) return null;
  return segs.reduce((s, x) => s + x.cost, 0) / km;
}

export function currentKm(car, refuels, expenses) {
  let km = Number(car?.initialKm) || 0;
  for (const r of refuels || []) if (Number.isFinite(r?.odometer) && r.odometer > km) km = r.odometer;
  for (const e of expenses || []) if (Number.isFinite(e?.odometer) && e.odometer > km) km = e.odometer;
  return km;
}

// ---------- Gastos ----------
export function monthSpend(refuels, expenses, ym) {
  let fuel = 0;
  let other = 0;
  for (const r of refuels || []) if (String(r.date).slice(0, 7) === ym) fuel += r.total || 0;
  for (const e of expenses || []) if (String(e.date).slice(0, 7) === ym) other += e.amount || 0;
  return { fuel, other, total: fuel + other };
}

export function monthlySpendSeries(refuels, expenses, endYm, months = 12) {
  const y = +endYm.slice(0, 4);
  const m = +endYm.slice(5, 7);
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const idx = y * 12 + (m - 1) - i;
    const ym = `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
    const { fuel, other } = monthSpend(refuels, expenses, ym);
    out.push({ ym, fuel, other });
  }
  return out;
}

// ---------- Viagem ----------
export function tripCost({ km, l100, pricePerLiter, tolls = 0, people = 1 } = {}) {
  if (!(km > 0) || !(l100 > 0) || !(pricePerLiter > 0) || !(people >= 1)) return null;
  const liters = (km * l100) / 100;
  const fuelCost = liters * pricePerLiter;
  const total = fuelCost + (tolls > 0 ? tolls : 0);
  return { liters, fuelCost, total, perPerson: total / people };
}

// ---------- Prazos ----------
export function nextInspection(registrationDate, lastInspectionDate, today) {
  if (!registrationDate) return null;
  const regYear = +registrationDate.slice(0, 4);
  const todayYear = +today.slice(0, 4);
  const ages = [4, 6, 8];
  for (let a = 9; a < 200 && regYear + a <= todayYear + 30; a++) ages.push(a);
  for (const age of ages) {
    const due = anniversary(registrationDate, regYear + age);
    if (lastInspectionDate) {
      if (lastInspectionDate >= minusMonths(due, 3)) continue;
      return { date: due, overdue: due < today };
    }
    if (due >= today) return { date: due, overdue: false };
  }
  return null;
}

export function nextIuc(registrationDate, expenses, today) {
  if (!registrationDate) return null;
  const month = registrationDate.slice(5, 7);
  const todayYm = today.slice(0, 7);
  const todayYear = +today.slice(0, 4);
  for (let y = todayYear; y <= todayYear + 2; y++) {
    const ym = `${y}-${month}`;
    if (ym < todayYm) continue;
    const paid = (expenses || []).some((e) => e.category === "iuc" && String(e.date).slice(0, 7) === ym);
    if (paid) continue;
    return { month: ym, dueBy: ymd(y, +month, daysIn(y, +month)) };
  }
  return null;
}

export function nextInsurance(renewalDate, today) {
  if (!renewalDate) return null;
  const todayYear = +today.slice(0, 4);
  const thisYear = anniversary(renewalDate, todayYear);
  return thisYear >= today ? thisYear : anniversary(renewalDate, todayYear + 1);
}

export function oilStatus(car, km) {
  if (!car || !(car.oilIntervalKm > 0) || !Number.isFinite(car.lastOilKm)) return null;
  const dueKm = car.lastOilKm + car.oilIntervalKm;
  return { dueKm, remainingKm: dueKm - km };
}

export function carReminders(car, refuels, expenses, today) {
  const out = [];
  const insp = nextInspection(car.registrationDate, car.lastInspectionDate, today);
  if (insp) out.push({ kind: "inspecao", date: insp.date, overdue: insp.overdue, remainingKm: null });
  const iuc = nextIuc(car.registrationDate, expenses, today);
  if (iuc) out.push({ kind: "iuc", date: iuc.dueBy, overdue: false, remainingKm: null });
  const ins = nextInsurance(car.insuranceRenewalDate, today);
  if (ins) out.push({ kind: "seguro", date: ins, overdue: false, remainingKm: null });
  const oil = oilStatus(car, currentKm(car, refuels, expenses));
  if (oil) out.push({ kind: "oleo", date: null, overdue: oil.remainingKm < 0, remainingKm: oil.remainingKm });
  const rank = (r) => (r.overdue ? 0 : r.date ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || (a.date && b.date ? a.date.localeCompare(b.date) : 0));
}
