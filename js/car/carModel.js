// carModel.js
// Modelo do separador Carro: normalização, mapeamento para o Supabase e preço por litro.
// Sem imports, para poder ser testado com node --test.

export const FUELS = {
  gasolina: "Gasolina",
  gasoleo: "Gasóleo",
  gpl: "GPL",
  eletrico: "Elétrico",
  hibrido: "Híbrido",
};

export const EXPENSE_CATEGORIES = {
  seguro: "Seguro",
  iuc: "IUC",
  inspecao: "Inspeção",
  revisao: "Revisão",
  pneus: "Pneus",
  portagens: "Portagens",
  estacionamento: "Estacionamento",
  lavagem: "Lavagem",
  reparacao: "Reparação",
  outro: "Outro",
};

export const DEFAULT_PHOTO_SETTINGS = { focusX: 50, focusY: 50, blur: { on: false, x: 50, y: 80, size: 12 } };

function genId() {
  return globalThis.crypto.randomUUID();
}

function cleanId(v) {
  return typeof v === "string" && v.trim() ? v : genId();
}

function str(v, min, max) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length >= min && s.length <= max ? s : null;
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

function validTime(v) {
  if (typeof v !== "string") return null;
  const m = /^(\d{2}):(\d{2})/.exec(v);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${m[1]}:${m[2]}`;
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function intIn(v, min, max) {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

// Arredonda a 2 casas e exige >= 0,01 (0,00 seria rejeitado pela BD).
function money2(v, max) {
  const n = num(v);
  if (n === null) return null;
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return r >= 0.01 && r <= max ? r : null;
}

function numIn(v, minExclusive, max) {
  const n = num(v);
  return n !== null && n > minExclusive && n <= max ? n : null;
}

function clampOr(v, min, max, dflt) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

export function normalizePhotoSettings(raw) {
  const d = DEFAULT_PHOTO_SETTINGS;
  const s = raw && typeof raw === "object" ? raw : {};
  const b = s.blur && typeof s.blur === "object" ? s.blur : {};
  return {
    focusX: clampOr(s.focusX, 0, 100, d.focusX),
    focusY: clampOr(s.focusY, 0, 100, d.focusY),
    blur: {
      on: b.on === true,
      x: clampOr(b.x, 0, 100, d.blur.x),
      y: clampOr(b.y, 0, 100, d.blur.y),
      size: clampOr(b.size, 4, 40, d.blur.size),
    },
  };
}

export function normalizeCar(raw) {
  if (!raw || typeof raw !== "object") return null;
  const make = str(raw.make, 1, 40);
  const model = str(raw.model, 1, 60);
  if (!make || !model) return null;
  if (typeof raw.fuel !== "string" || !Object.hasOwn(FUELS, raw.fuel)) return null;
  const color = str(raw.color, 1, 30);
  const plate = str(raw.plate, 1, 12);
  const photoVersion = str(raw.photoVersion === null || raw.photoVersion === undefined ? null : String(raw.photoVersion), 1, 40);
  return {
    id: cleanId(raw.id),
    make,
    model,
    year: intIn(raw.year, 1950, 2100),
    fuel: raw.fuel,
    color,
    plate,
    registrationDate: validDate(raw.registrationDate),
    lastInspectionDate: validDate(raw.lastInspectionDate),
    insuranceRenewalDate: validDate(raw.insuranceRenewalDate),
    oilIntervalKm: intIn(raw.oilIntervalKm, 1000, 50000),
    lastOilKm: intIn(raw.lastOilKm, 0, 100000000),
    initialKm: intIn(raw.initialKm, 0, 100000000) ?? 0,
    photoVersion,
    photoSettings: normalizePhotoSettings(raw.photoSettings),
    position: intIn(raw.position, -1000000, 1000000) ?? 0,
  };
}

export function normalizeRefuel(raw) {
  if (!raw || typeof raw !== "object") return null;
  const date = validDate(raw.date);
  const odometer = intIn(raw.odometer, 0, 100000000);
  const liters = money2(raw.liters, 200);
  const total = money2(raw.total, 1000);
  if (!date || odometer === null || liters === null || total === null) return null;
  if (typeof raw.carId !== "string" || !raw.carId) return null;
  return {
    id: cleanId(raw.id),
    carId: raw.carId,
    date,
    time: validTime(raw.time),
    odometer,
    liters,
    total,
    fullTank: raw.fullTank !== false,
    station: str(raw.station, 1, 60),
  };
}

export function normalizeExpense(raw) {
  if (!raw || typeof raw !== "object") return null;
  const date = validDate(raw.date);
  const amount = money2(raw.amount, 100000);
  if (!date || amount === null) return null;
  if (typeof raw.category !== "string" || !Object.hasOwn(EXPENSE_CATEGORIES, raw.category)) return null;
  if (typeof raw.carId !== "string" || !raw.carId) return null;
  return {
    id: cleanId(raw.id),
    carId: raw.carId,
    date,
    category: raw.category,
    amount,
    odometer: intIn(raw.odometer, 0, 100000000),
    notes: str(raw.notes, 1, 200),
  };
}

// ---------- Supabase ----------
export function carToRow(car, userId) {
  return {
    id: car.id,
    user_id: userId,
    make: car.make,
    model: car.model,
    year: car.year ?? null,
    fuel: car.fuel,
    color: car.color ?? null,
    plate: car.plate ?? null,
    registration_date: car.registrationDate ?? null,
    last_inspection_date: car.lastInspectionDate ?? null,
    insurance_renewal_date: car.insuranceRenewalDate ?? null,
    oil_interval_km: car.oilIntervalKm ?? null,
    last_oil_km: car.lastOilKm ?? null,
    initial_km: car.initialKm ?? 0,
    photo_version: car.photoVersion ?? null,
    photo_settings: car.photoSettings,
    position: car.position ?? 0,
  };
}

// O resultado passa por normalizeCar, que aplica os limites e as omissões.
export function rowToCar(row) {
  return normalizeCar({
    id: row.id,
    make: row.make,
    model: row.model,
    year: row.year,
    fuel: row.fuel,
    color: row.color,
    plate: row.plate,
    registrationDate: row.registration_date,
    lastInspectionDate: row.last_inspection_date,
    insuranceRenewalDate: row.insurance_renewal_date,
    oilIntervalKm: row.oil_interval_km,
    lastOilKm: row.last_oil_km,
    initialKm: row.initial_km,
    photoVersion: row.photo_version,
    photoSettings: row.photo_settings,
    position: row.position,
  });
}

export function refuelToRow(r, userId) {
  return {
    id: r.id,
    user_id: userId,
    car_id: r.carId,
    refuel_date: r.date,
    refuel_time: r.time ?? null,
    odometer: r.odometer,
    liters: r.liters,
    total: r.total,
    full_tank: !!r.fullTank,
    station: r.station ?? null,
  };
}

export function rowToRefuel(row) {
  return normalizeRefuel({
    id: row.id,
    carId: row.car_id,
    date: row.refuel_date,
    time: row.refuel_time,
    odometer: row.odometer,
    liters: row.liters,
    total: row.total,
    fullTank: row.full_tank,
    station: row.station,
  });
}

export function expenseToRow(e, userId) {
  return {
    id: e.id,
    user_id: userId,
    car_id: e.carId,
    expense_date: e.date,
    category: e.category,
    amount: e.amount,
    odometer: e.odometer ?? null,
    notes: e.notes ?? null,
  };
}

export function rowToExpense(row) {
  return normalizeExpense({
    id: row.id,
    carId: row.car_id,
    date: row.expense_date,
    category: row.category,
    amount: row.amount,
    odometer: row.odometer,
    notes: row.notes,
  });
}

export function pricePerLiter(refuel) {
  return refuel.total / refuel.liters;
}
