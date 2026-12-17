// carModals.js
// Janelas do Carro: criar/editar/apagar carro, trocar de carro e abastecimentos.
// (A janela da foto está em photoModal.js.)

import { state } from "../state.js";
import { parseDecimal, showToast, todayLocal } from "../utils.js";
import {
  addCar, updateCar, removeCar, restoreCar, setActiveCar, getActiveCar,
  addRefuel, updateRefuel, removeRefuel, restoreRefuel,
} from "./carState.js";
import { FUELS, pricePerLiter } from "./carModel.js";
import { currentKm } from "./carCalc.js";
import { forgetCarPhoto } from "./photoSync.js";
import { createDialog } from "./dialogs.js";
import { el, carTitle, formatKm, formatPrice } from "./carFormat.js";
import { init as initPhotoModal, openCarPhotoModal } from "./photoModal.js";
import { init as initExpenseModal, openExpenseModal } from "./expenseModal.js";
import { icon } from "../icons.js";

export { openCarPhotoModal, openExpenseModal };

const $ = selector => document.querySelector(selector);

// ---------- Carro ----------

let editingCarId = null;
let carDialog = null;

function setCarError(message, field) {
  $("#carError").textContent = message || "";
  document.querySelectorAll("#carForm [aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }
}

const FAIL = Symbol("invalid");

// Campo opcional com inteiro entre min e max. Devolve null (vazio), o número ou FAIL.
function readOptionalInt(input, min, max, message) {
  const raw = input.value.trim().replace(/\s/g, "");
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    setCarError(message, input);
    return FAIL;
  }
  return n;
}

function readCarForm() {
  const makeInput = $("#carMakeInput");
  const modelInput = $("#carModelInput");
  const colorInput = $("#carColorInput");
  const plateInput = $("#carPlateInput");
  const make = makeInput.value.trim();
  const model = modelInput.value.trim();
  const color = colorInput.value.trim();
  const plate = plateInput.value.trim();

  if (make.length < 1) return void setCarError("Escreve a marca.", makeInput);
  if (make.length > 40) return void setCarError("A marca pode ter até 40 caracteres.", makeInput);
  if (model.length < 1) return void setCarError("Escreve o modelo.", modelInput);
  if (model.length > 60) return void setCarError("O modelo pode ter até 60 caracteres.", modelInput);
  const year = readOptionalInt($("#carYearInput"), 1950, 2100, "O ano tem de estar entre 1950 e 2100.");
  if (year === FAIL) return;
  if (color.length > 30) return void setCarError("A cor pode ter até 30 caracteres.", colorInput);
  if (plate.length > 12) return void setCarError("A matrícula pode ter até 12 caracteres.", plateInput);
  const initialKm = readOptionalInt($("#carInitialKmInput"), 0, 100000000, "Os quilómetros iniciais têm de ser um número inteiro (0 ou mais).");
  if (initialKm === FAIL) return;
  const oilIntervalKm = readOptionalInt($("#carOilIntervalInput"), 1000, 50000, "O intervalo do óleo tem de estar entre 1 000 e 50 000 km.");
  if (oilIntervalKm === FAIL) return;
  const lastOilKm = readOptionalInt($("#carLastOilInput"), 0, 100000000, "Os km da última mudança têm de ser um número inteiro (0 ou mais).");
  if (lastOilKm === FAIL) return;

  return {
    make,
    model,
    year,
    fuel: $("#carFuelInput").value,
    color: color || null,
    plate: plate || null,
    initialKm: initialKm ?? 0,
    registrationDate: $("#carRegDateInput").value || null,
    lastInspectionDate: $("#carInspectionInput").value || null,
    insuranceRenewalDate: $("#carInsuranceInput").value || null,
    oilIntervalKm,
    lastOilKm,
  };
}

function handleCarSubmit(event) {
  event.preventDefault();
  const data = readCarForm();
  if (!data) return;
  try {
    if (editingCarId) {
      updateCar(editingCarId, data);
    } else {
      const created = addCar(data);
      setActiveCar(created.id);
    }
  } catch {
    setCarError("Não foi possível guardar. Confirma os dados.");
    return;
  }
  const wasNew = !editingCarId;
  carDialog.close();
  showToast(wasNew ? "Carro adicionado." : "Carro guardado.");
}

function handleCarDelete() {
  const car = state.car.cars.find(c => c.id === editingCarId);
  if (!car) return;
  if (!window.confirm(`Apagar o carro "${carTitle(car)}" e todos os registos?`)) return;
  const removed = removeCar(car.id);
  carDialog.close();
  if (!removed.car) {
    forgetCarPhoto(car.id);
    return;
  }
  // A foto só é esquecida quando já não dá para anular (expira, outro toast, ou página fechada).
  let done = false;
  const forget = () => {
    if (done) return;
    done = true;
    window.removeEventListener("pagehide", forget);
    forgetCarPhoto(car.id);
  };
  window.addEventListener("pagehide", forget);
  showToast("Carro apagado.", {
    actionLabel: "Anular",
    onAction: () => {
      done = true;
      window.removeEventListener("pagehide", forget);
      restoreCar(removed);
    },
    onClose: forget,
  });
}

export function openCarModal({ car } = {}) {
  const current = car ? state.car.cars.find(c => c.id === car.id) || car : null;
  editingCarId = current ? current.id : null;
  if (!carDialog.open()) { editingCarId = null; return; }

  $("#carForm").reset();
  setCarError("");
  $("#carModalTitle").textContent = current ? "Editar carro" : "Novo carro";
  $("#carMakeInput").value = current?.make ?? "";
  $("#carModelInput").value = current?.model ?? "";
  $("#carYearInput").value = current?.year ?? "";
  $("#carFuelInput").value = current?.fuel ?? "gasolina";
  $("#carColorInput").value = current?.color ?? "";
  $("#carPlateInput").value = current?.plate ?? "";
  $("#carInitialKmInput").value = current ? current.initialKm : "";
  $("#carRegDateInput").value = current?.registrationDate ?? "";
  $("#carInspectionInput").value = current?.lastInspectionDate ?? "";
  $("#carInsuranceInput").value = current?.insuranceRenewalDate ?? "";
  $("#carOilIntervalInput").value = current?.oilIntervalKm ?? "";
  $("#carLastOilInput").value = current?.lastOilKm ?? "";
  $("#carDeleteButton").hidden = !current;
  $("#carMakeInput").focus();
}

// ---------- Trocar carro ----------

let switchDialog = null;

function renderSwitchList() {
  const active = getActiveCar();
  const items = [...state.car.cars]
    .sort((a, b) => a.position - b.position)
    .map(car => {
      const li = el("li");
      const isActive = active?.id === car.id;
      const btn = el("button", `car-switch-item${isActive ? " active" : ""}`);
      btn.type = "button";
      if (isActive) btn.setAttribute("aria-current", "true");
      btn.append(el("span", "car-switch-name", carTitle(car)));
      if (car.plate) btn.append(el("span", "car-switch-plate", car.plate));
      const check = el("span", "car-switch-check");
      if (isActive) check.append(icon("check"));
      btn.append(check);
      btn.addEventListener("click", () => {
        setActiveCar(car.id);
        switchDialog.close();
      });
      li.append(btn);
      return li;
    });
  $("#carSwitchList").replaceChildren(...items);
}

export function openCarSwitchModal() {
  if (!switchDialog.open()) return;
  renderSwitchList();
  ($("#carSwitchList .car-switch-item.active") || $("#carSwitchAddButton")).focus();
}

// ---------- Abastecimentos ----------

let refuelDialog = null;
let editingRefuelId = null;
let refuelCarId = null;

function setRefuelError(message, field) {
  $("#refuelError").textContent = message || "";
  document.querySelectorAll("#refuelForm [aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }
}

// Texto "12,5" ou "12.5" -> número; vazio ou inválido -> NaN.
function readDecimal(input) {
  const raw = input.value.trim();
  return raw === "" ? NaN : parseDecimal(raw, NaN);
}

function updatePrice() {
  const liters = readDecimal($("#refuelLitersInput"));
  const total = readDecimal($("#refuelTotalInput"));
  $("#refuelPrice").textContent = liters > 0 && total > 0 ? `${formatPrice(pricePerLiter({ liters, total }))} €/L` : "—";
}

// Aviso (não bloqueia): km abaixo do abastecimento anterior, por data.
function updateOdometerWarning() {
  const warning = $("#refuelWarning");
  warning.textContent = "";
  const odoRaw = $("#refuelOdometerInput").value.trim().replace(/\s/g, "");
  const odometer = Number(odoRaw);
  const date = $("#refuelDateInput").value;
  if (odoRaw === "" || !Number.isInteger(odometer) || !date) return;
  const previous = state.car.refuels
    .filter(r => r.carId === refuelCarId && r.id !== editingRefuelId && r.date <= date)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || "").localeCompare(String(b.time || "")) || a.odometer - b.odometer)
    .pop();
  if (previous && odometer < previous.odometer) {
    warning.textContent = `Atenção: o abastecimento anterior tem ${formatKm(previous.odometer)} km, mais do que isto.`;
  }
}

function readRefuelForm() {
  const dateInput = $("#refuelDateInput");
  const odoInput = $("#refuelOdometerInput");
  const litersInput = $("#refuelLitersInput");
  const totalInput = $("#refuelTotalInput");
  const stationInput = $("#refuelStationInput");
  const date = dateInput.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void setRefuelError("Escolhe a data.", dateInput);
  const odoRaw = odoInput.value.trim().replace(/\s/g, "");
  const odometer = Number(odoRaw);
  if (odoRaw === "" || !Number.isInteger(odometer) || odometer < 0 || odometer > 100000000) {
    return void setRefuelError("Os quilómetros têm de ser um número inteiro (0 ou mais).", odoInput);
  }
  const liters = readDecimal(litersInput);
  if (!(liters > 0 && liters <= 200)) return void setRefuelError("Os litros têm de ser maiores que 0 e até 200.", litersInput);
  const total = readDecimal(totalInput);
  if (!(total > 0 && total <= 1000)) return void setRefuelError("O total tem de ser maior que 0 e até 1 000 €.", totalInput);
  const station = stationInput.value.trim();
  if (station.length > 60) return void setRefuelError("O posto pode ter até 60 caracteres.", stationInput);
  return {
    date,
    time: $("#refuelTimeInput").value || null,
    odometer,
    liters,
    total,
    fullTank: $("#refuelFullInput").checked,
    station: station || null,
  };
}

function handleRefuelSubmit(event) {
  event.preventDefault();
  const data = readRefuelForm();
  if (!data) return;
  try {
    if (editingRefuelId) updateRefuel(editingRefuelId, data);
    else addRefuel({ ...data, carId: refuelCarId });
  } catch {
    setRefuelError("Não foi possível guardar. Confirma os dados.");
    return;
  }
  refuelDialog.close();
  showToast("Abastecimento guardado.");
}

function handleRefuelDelete() {
  if (!editingRefuelId) return;
  const removed = removeRefuel(editingRefuelId);
  refuelDialog.close();
  if (!removed) return;
  showToast("Abastecimento apagado.", {
    actionLabel: "Anular",
    onAction: () => restoreRefuel(removed),
  });
}

export function openRefuelModal({ refuel, carId } = {}) {
  const current = refuel ? state.car.refuels.find(r => r.id === refuel.id) || refuel : null;
  const car = state.car.cars.find(c => c.id === (current?.carId ?? carId)) || getActiveCar();
  if (!car) return;
  if (!refuelDialog.open()) return;
  editingRefuelId = current ? current.id : null;
  refuelCarId = car.id;

  $("#refuelForm").reset();
  setRefuelError("");
  $("#refuelModalTitle").textContent = current ? "Editar abastecimento" : "Registar abastecimento";
  $("#refuelDateInput").value = current?.date ?? todayLocal();
  $("#refuelTimeInput").value = current?.time ?? "";
  const carRefuels = state.car.refuels.filter(r => r.carId === car.id);
  const carExpenses = state.car.expenses.filter(e => e.carId === car.id);
  const km = currentKm(car, carRefuels, carExpenses);
  $("#refuelOdometerInput").value = current ? current.odometer : (km > 0 ? km : "");
  $("#refuelLitersInput").value = current ? String(current.liters).replace(".", ",") : "";
  $("#refuelTotalInput").value = current ? String(current.total).replace(".", ",") : "";
  $("#refuelFullInput").checked = current ? current.fullTank : true;
  $("#refuelStationInput").value = current?.station ?? "";
  $("#refuelDeleteButton").hidden = !current;
  updatePrice();
  updateOdometerWarning();
  (current ? $("#refuelOdometerInput") : $("#refuelLitersInput")).focus();
}

// ---------- Arranque ----------

export function init() {
  const fuelSelect = $("#carFuelInput");
  fuelSelect.replaceChildren(...Object.entries(FUELS).map(([value, label]) => {
    const option = el("option", "", label);
    option.value = value;
    return option;
  }));

  carDialog = createDialog("carModal", { fallbackFocus: "[data-key=car-edit], [data-key=car-empty-add], [data-key=car-switch]" });
  $("#carForm").addEventListener("submit", handleCarSubmit);
  $("#carDeleteButton").addEventListener("click", handleCarDelete);

  switchDialog = createDialog("carSwitchModal", { fallbackFocus: "[data-key=car-switch], [data-key=car-empty-add]" });
  $("#carSwitchAddButton").addEventListener("click", () => {
    switchDialog.close();
    openCarModal();
  });

  refuelDialog = createDialog("refuelModal", { fallbackFocus: "[data-key=car-cta]" });
  $("#refuelForm").addEventListener("submit", handleRefuelSubmit);
  $("#refuelDeleteButton").addEventListener("click", handleRefuelDelete);
  for (const id of ["#refuelLitersInput", "#refuelTotalInput"]) $(id).addEventListener("input", updatePrice);
  for (const id of ["#refuelOdometerInput", "#refuelDateInput"]) $(id).addEventListener("input", updateOdometerWarning);

  initExpenseModal();
  initPhotoModal();
}
