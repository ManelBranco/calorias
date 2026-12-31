// mealPhoto.js
// Foto do prato: escolhe a imagem, pede a estimativa à função `prato` e mostra
// os alimentos encontrados, cada um com a sua quantidade para acertar. O total dos
// que ficam marcados preenche o formulário.

import { supabase } from "../supabase/supabaseClient.js";
import { syncUserId } from "../state.js";
import { resizePhoto } from "../car/photoImage.js";
import { lang } from "../i18n.js";
import { decimalToInput, formatCalories, formatGrams, parseDecimal } from "../utils.js";
import { mealTotal, scaleItem } from "./mealTotal.js";

const $ = selector => document.querySelector(selector);
const MAX_GRAMS = 5000;
const MAX_SIDE = 1024; // chega para reconhecer a comida e fica barato
let request = 0;       // uma foto nova, ou fechar a janela, descarta a resposta anterior
let items = [];        // { base: estimativa da foto, grams: quantidade atual, on }
let previewUrl = null;
let onTotal = () => {};

const ERRORS = {
  unauthorized: "Entra na tua conta para usar a foto do prato.",
  not_configured: "A foto do prato ainda não está ligada.",
  user_limit: "Já usaste as 20 fotos de hoje. Amanhã há mais.",
  app_limit: "A foto do prato chegou ao limite de hoje. Tenta amanhã.",
  offline: "Sem ligação à internet.",
};
const FAILED = "Não consegui analisar a foto. Tenta outra vez.";

const toDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function setStatus(text, busy = false) {
  $("#mealPhotoStatus").textContent = text;
  $("#mealPhoto").setAttribute("aria-busy", String(busy));
  $("#mealPhotoButton").disabled = busy;
}

function setPreview(blob) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = blob ? URL.createObjectURL(blob) : null;
  const img = $("#mealPhotoImg");
  img.hidden = !previewUrl;
  if (previewUrl) img.src = previewUrl;
  else img.removeAttribute("src");
}

// Parte sempre da estimativa da foto: apagar o número e escrever outro não perde nada.
const current = item => scaleItem(item.base, item.grams);

// Calorias numa linha, macros na outra.
function showValues(el, v) {
  const calories = document.createElement("span");
  calories.textContent = formatCalories(v.calories);
  const macros = document.createElement("span");
  macros.textContent = `P ${formatGrams(v.protein)} G ${formatGrams(v.fat)} H ${formatGrams(v.carbs)}`;
  el.replaceChildren(calories, macros);
}

function sendTotal(first = false) {
  const total = mealTotal(items.filter(i => i.on && i.grams > 0).map(current));
  showValues($("#mealPhotoTotal"), total);
  onTotal(total, first);
}

function totalNode() {
  const li = document.createElement("li");
  const label = document.createElement("strong");
  label.textContent = "Total";
  const values = document.createElement("small");
  values.id = "mealPhotoTotal";
  li.className = "meal-photo-total";
  li.append(label, values);
  return li;
}

function itemNode(item) {
  const li = document.createElement("li");
  const label = document.createElement("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = item.on;
  const name = document.createElement("span");
  name.translate = false;
  name.textContent = item.base.name;
  const small = document.createElement("small");
  label.append(box, name, small);

  // Fora da etiqueta: tocar na quantidade não tira o alimento.
  const wrap = document.createElement("span");
  wrap.className = "input-wrapper";
  const grams = document.createElement("input");
  grams.type = "text";
  grams.inputMode = "decimal";
  grams.setAttribute("aria-label", `Quantidade de ${item.base.name}`);
  const unit = document.createElement("small");
  unit.textContent = "g";
  wrap.append(grams, unit);

  const refresh = () => showValues(small, current(item));
  grams.value = decimalToInput(item.grams);
  refresh();

  box.addEventListener("change", () => {
    item.on = box.checked;
    grams.disabled = !item.on;
    sendTotal();
  });
  grams.addEventListener("focus", () => grams.select());
  grams.addEventListener("input", () => {
    item.grams = Math.min(MAX_GRAMS, Math.max(0, parseDecimal(grams.value)));
    refresh();
    sendTotal();
  });
  // Ao sair: vazio volta à estimativa da foto; o resto fica com o número que está a contar.
  grams.addEventListener("change", () => {
    if (!grams.value.trim()) item.grams = item.base.grams;
    grams.value = decimalToInput(item.grams);
    refresh();
    sendTotal();
  });
  li.append(label, wrap);
  return li;
}

function renderItems() {
  // Com a refeição preenchida, a pesquisa e o leitor saem do caminho até ao "Guardar".
  $("#itemModal").classList.toggle("has-meal", items.length > 0);
  $("#mealPhotoList").replaceChildren(...items.map(itemNode), ...(items.length ? [totalNode()] : []));
}

async function analyze(file) {
  const mine = ++request;
  items = [];
  renderItems();
  setPreview(null);
  setStatus("A ver o que há no prato…", true);
  const fail = message => { if (mine === request) setStatus(message); };
  if (!navigator.onLine) return fail(ERRORS.offline);
  let blob;
  try {
    blob = await resizePhoto(file, MAX_SIDE);
  } catch (err) {
    return fail(err.message);
  }
  if (mine !== request) return undefined;
  setPreview(blob);
  try {
    const { data, error } = await supabase.functions.invoke("prato", { body: { image: await toDataUrl(blob), lang } });
    if (error) {
      const code = await error.context?.json?.().then(b => b.error, () => null);
      return fail(ERRORS[code] ?? FAILED);
    }
    if (mine !== request) return undefined;
    if (!Array.isArray(data?.items)) return fail(FAILED);
    if (!data.items.length) return fail("Não encontrei comida nesta foto.");
    items = data.items.map(base => ({ base, grams: base.grams, on: true }));
  } catch {
    return fail(FAILED);
  }
  renderItems();
  setStatus("É uma estimativa. Tira o que não comeste e acerta as gramas de cada alimento.");
  sendTotal(true);
  return undefined;
}

// Tem de correr dentro do toque: o browser só abre a câmara nessa altura.
export function pickMealPhoto() {
  if (!syncUserId()) return setStatus(ERRORS.unauthorized);
  return $("#mealPhotoInput").click();
}

export function resetMealPhoto() {
  request++;
  items = [];
  renderItems();
  setPreview(null);
  setStatus("");
}

export function init(handleTotal) {
  onTotal = handleTotal;
  $("#mealPhotoButton").addEventListener("click", pickMealPhoto);
  $("#mealPhotoInput").addEventListener("change", e => {
    const file = e.target.files[0];
    e.target.value = ""; // deixa escolher a mesma foto outra vez
    if (file) analyze(file);
  });
}
