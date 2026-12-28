// mealPhoto.js
// Foto do prato: escolhe a imagem, pede a estimativa à função `prato` e mostra
// os alimentos encontrados. O total dos que ficam marcados preenche o formulário.

import { supabase } from "../supabase/supabaseClient.js";
import { syncUserId } from "../state.js";
import { resizePhoto } from "../car/photoImage.js";
import { lang } from "../i18n.js";
import { numberFormatter } from "../utils.js";
import { mealTotal } from "./mealTotal.js";

const $ = selector => document.querySelector(selector);
const MAX_SIDE = 1024; // chega para reconhecer a comida e fica barato
let request = 0;       // uma foto nova, ou fechar a janela, descarta a resposta anterior
let items = [];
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

function renderItems() {
  // Com a refeição preenchida, a pesquisa e o leitor saem do caminho até ao "Guardar".
  $("#itemModal").classList.toggle("has-meal", items.length > 0);
  $("#mealPhotoList").replaceChildren(...items.map(item => {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = item.on;
    box.addEventListener("change", () => {
      item.on = box.checked;
      onTotal(mealTotal(items.filter(i => i.on)));
    });
    const name = document.createElement("span");
    name.textContent = item.name;
    const small = document.createElement("small");
    small.textContent = `${numberFormatter.format(item.grams)} g · ${numberFormatter.format(item.calories)} kcal`;
    label.append(box, name, small);
    li.append(label);
    return li;
  }));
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
    items = data.items.map(i => ({ ...i, on: true }));
  } catch {
    return fail(FAILED);
  }
  renderItems();
  setStatus("É uma estimativa. Tira o que não comeste e acerta os valores antes de guardar.");
  onTotal(mealTotal(items));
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
