// photoModal.js
// Janela da foto do carro: escolher ficheiro, enquadramento (centro) e desfoque da matrícula.
// A foto e a matrícula só existem no browser e no Supabase do utilizador.

import { state } from "../state.js";
import { showToast } from "../utils.js";
import { updateCar } from "./carState.js";
import { normalizePhotoSettings } from "./carModel.js";
import { getPhoto } from "./photoStore.js";
import { setCarPhoto, removeCarPhoto } from "./photoSync.js";
import { createDialog } from "./dialogs.js";

const $ = selector => document.querySelector(selector);

let dialog = null;
let carId = null;
let draft = null;       // photoSettings em edição
let newFile = null;     // ficheiro escolhido agora (ainda não guardado)
let hasStored = false;  // já existe foto guardada neste dispositivo
let previewUrl = null;
let mode = "focus";
let busy = false;
let openToken = 0;

function setError(message) {
  $("#carPhotoError").textContent = message || "";
}

function setPreviewUrl(url) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = url;
}

function setMode(next) {
  mode = next;
  document.querySelectorAll("#carPhotoMode [data-mode]").forEach(btn => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", String(active));
  });
}

// Mostra/esconde a pré-visualização e posiciona o centro e a caixa do desfoque.
function renderPreview() {
  const has = !!previewUrl;
  $("#carPhotoPreview").hidden = !has;
  $("#carPhotoTools").hidden = !has;
  $("#carPhotoEmpty").hidden = has;
  $("#carPhotoRemoveButton").hidden = !(hasStored || newFile);
  if (!has) return;
  if ($("#carPhotoImg").src !== previewUrl) $("#carPhotoImg").src = previewUrl;
  const dot = $("#carPhotoDot");
  dot.style.left = `${draft.focusX}%`;
  dot.style.top = `${draft.focusY}%`;
  const box = $("#carPhotoBlurBox");
  box.hidden = !draft.blur.on;
  box.style.left = `${draft.blur.x}%`;
  box.style.top = `${draft.blur.y}%`;
  box.style.width = `${draft.blur.size}%`;
  $("#carPhotoBlurOn").checked = draft.blur.on;
  $("#carPhotoBlurSize").value = draft.blur.size;
}

// O <img> ocupa a largura toda e tem a proporção da foto (sem margens), por isso
// a posição do toque dá diretamente as percentagens.
function handlePreviewClick(event) {
  const rect = $("#carPhotoImg").getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
  const y = Math.min(100, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100));
  const r = v => Math.round(v * 10) / 10;
  if (mode === "plate") draft = { ...draft, blur: { ...draft.blur, on: true, x: r(x), y: r(y) } };
  else draft = { ...draft, focusX: r(x), focusY: r(y) };
  renderPreview();
}

function handleFileChosen() {
  const file = $("#carPhotoFile").files[0];
  if (!file) return;
  if (!String(file.type || "").startsWith("image/")) {
    setError("Escolhe uma imagem (JPG, PNG ou HEIC).");
    return;
  }
  setError("");
  newFile = file;
  setPreviewUrl(URL.createObjectURL(file));
  renderPreview();
}

async function handleSave() {
  if (busy) return;
  if (!newFile && !hasStored) {
    setError("Escolhe uma foto primeiro.");
    return;
  }
  busy = true;
  $("#carPhotoSaveButton").disabled = true;
  setError("");
  try {
    if (newFile) await setCarPhoto(carId, newFile, draft);
    else updateCar(carId, { photoSettings: normalizePhotoSettings(draft) });
  } catch (err) {
    busy = false;
    $("#carPhotoSaveButton").disabled = false;
    setError(err?.message || "Não foi possível guardar a foto.");
    return;
  }
  busy = false;
  $("#carPhotoSaveButton").disabled = false;
  dialog.close();
  showToast("Foto guardada.");
}

async function handleRemove() {
  if (busy) return;
  busy = true;
  try {
    await removeCarPhoto(carId);
  } catch (err) {
    busy = false;
    setError(err?.message || "Não foi possível remover a foto.");
    return;
  }
  busy = false;
  dialog.close();
  showToast("Foto removida.");
}

export async function openCarPhotoModal(id) {
  const car = state.car.cars.find(c => c.id === id);
  if (!car) return;
  if (!dialog.open()) return;
  const token = ++openToken;
  carId = id;
  draft = normalizePhotoSettings(car.photoSettings);
  newFile = null;
  hasStored = false;
  busy = false;
  $("#carPhotoSaveButton").disabled = false;
  $("#carPhotoFile").value = "";
  setError("");
  setMode("focus");
  setPreviewUrl(null);
  $("#carPhotoImg").removeAttribute("src");
  renderPreview();
  $("#carPhotoChooseButton").focus();

  const stored = await getPhoto(id);
  // A janela pode ter fechado (ou reaberto) enquanto a foto carregava.
  if (token !== openToken || !stored || newFile) return;
  hasStored = true;
  setPreviewUrl(URL.createObjectURL(stored.blob));
  renderPreview();
}

export function init() {
  dialog = createDialog("carPhotoModal", {
    canClose: () => !busy,
    onClose: () => {
      openToken++;
      setPreviewUrl(null);
      $("#carPhotoImg").removeAttribute("src");
      newFile = null;
    },
  });
  $("#carPhotoChooseButton").addEventListener("click", () => $("#carPhotoFile").click());
  $("#carPhotoFile").addEventListener("change", handleFileChosen);
  $("#carPhotoPreview").addEventListener("click", handlePreviewClick);
  $("#carPhotoSaveButton").addEventListener("click", handleSave);
  $("#carPhotoRemoveButton").addEventListener("click", handleRemove);
  document.querySelectorAll("#carPhotoMode [data-mode]").forEach(btn =>
    btn.addEventListener("click", () => setMode(btn.dataset.mode))
  );
  $("#carPhotoBlurOn").addEventListener("change", event => {
    draft = { ...draft, blur: { ...draft.blur, on: event.target.checked } };
    renderPreview();
  });
  $("#carPhotoBlurSize").addEventListener("input", event => {
    draft = { ...draft, blur: { ...draft.blur, size: Number(event.target.value) } };
    renderPreview();
  });
}
