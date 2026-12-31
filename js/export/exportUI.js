// exportUI.js
// Definições, "Os teus dados": guarda tudo num ficheiro Excel, feito no próprio aparelho.

import { state, MEALS, ACTIVITY_LEVELS, GOALS } from "../state.js";
import { showToast, todayLocal } from "../utils.js";
import { exportSheets } from "./exportData.js";
import { writeXlsx } from "./xlsxWrite.js";

const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast("Ficheiro guardado nas transferências");
}

async function save() {
  const button = document.querySelector("#exportButton");
  button.disabled = true;
  try {
    const today = todayLocal();
    const bytes = writeXlsx(exportSheets(state, { today, meals: MEALS, activities: ACTIVITY_LEVELS, goals: GOALS }));
    const file = new File([bytes], `prumo-${today}.xlsx`, { type: TYPE });
    // No iPhone, com a app instalada, guardar um ficheiro só funciona bem pela partilha.
    if (isIos() && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else download(file);
  } catch (err) {
    if (err?.name !== "AbortError") { console.error(err); showToast("Não deu para exportar agora"); }
  } finally {
    button.disabled = false;
  }
}

export function init() {
  document.querySelector("#exportButton").addEventListener("click", save);
}
