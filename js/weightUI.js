import { state, onChange, addWeightEntry } from "./state.js";
import { updateWeightProgressChart } from "./charts.js";
import { showToast, todayLocal, parseDecimal } from "./utils.js";

function render() {
  updateWeightProgressChart(state.weightHistory);
}

function bindEvents() {
  document.querySelector("#weightLogDate").value = todayLocal();
  document.querySelector("#addWeightLogButton").addEventListener("click", () => {
    const date = document.querySelector("#weightLogDate").value;
    const weight = parseDecimal(document.querySelector("#weightLogValue").value, NaN);
    if (!date || !Number.isFinite(weight) || weight <= 0) {
      showToast("Indica uma data e um peso válidos.");
      return;
    }
    addWeightEntry({ date, weight });
    document.querySelector("#weightLogValue").value = "";
    showToast("Peso guardado no histórico.");
  });
}

export function init() {
  bindEvents();
  render();
  onChange(render);
}
