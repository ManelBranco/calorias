import { state, addItem, updateItem, MEALS, toggleFavorite } from "./state.js";
import { searchOpenFoodFacts, fetchProductByEan, handleApiError, nutrimentsPer100g, packageQuantityOf } from "./api.js";
import * as scanner from "./scanner.js";
import { parseDecimal, decimalToInput, showToast } from "./utils.js";
import { icon } from "./icons.js";
import { searchLocalFoods } from "./food/foodSearch.js";
import { init as initMealPhoto, resetMealPhoto, pickMealPhoto } from "./food/mealPhoto.js";

const $ = selector => document.querySelector(selector);

// Valores nutricionais por 100 g/ml do alimento no formulário. Quando existem,
// mudar a quantidade consumida recalcula as calorias e os macros.
let currentProductPer100g = null;
let currentBarcode = "";
let editingItem = null;
let lastFocusedElement = null;
let searchTimer;
let searchRequestId = 0;
let mealPhotoName = ""; // nome posto pela foto: só muda sozinho se não o tiveres editado

function renderMealSelectOptions() {
  const select = $("#itemMealSelect");
  select.replaceChildren(...Object.entries(MEALS).map(([key, label]) => new Option(label, key)));
}

function getFocusableElements() {
  const modal = $("#itemModal .modal");
  return Array.from(modal.querySelectorAll("input, select, button, textarea, [href]"))
    .filter(el => !el.disabled && el.offsetParent !== null);
}

function handleModalKeydown(e) {
  if (e.key === "Escape") {
    closeModal();
    return;
  }
  if (e.key !== "Tab") return;
  const focusable = getFocusableElements();
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

// Deduz os valores por 100 g de um item já guardado (para poder mudar a quantidade ao editar).
function per100gFromItem(item) {
  if (!(item.quantity > 0)) return null;
  const factor = 100 / item.quantity;
  return {
    calories: item.calories * factor,
    protein: item.protein * factor,
    fat: item.fat * factor,
    carbs: item.carbs * factor,
  };
}

function fillForm(values) {
  $("#itemNameInput").value = values.name || "";
  $("#packageQuantityInput").value = values.packageQuantity ? decimalToInput(values.packageQuantity) : "";
  $("#packagePriceInput").value = values.packagePrice ? decimalToInput(values.packagePrice) : "";
  $("#itemQuantityInput").value = decimalToInput(values.quantity || 100);
  $("#itemCaloriesInput").value = Math.round(values.calories || 0);
  $("#itemProteinInput").value = decimalToInput(values.protein);
  $("#itemFatInput").value = decimalToInput(values.fat);
  $("#itemCarbsInput").value = decimalToInput(values.carbs);
  $("#itemPriceInput").value = decimalToInput(values.price);
}

export function openModal(meal = "snacks", itemToEdit = null) {
  lastFocusedElement = document.activeElement;
  editingItem = itemToEdit;
  currentProductPer100g = editingItem ? per100gFromItem(editingItem) : null;
  currentBarcode = editingItem?.barcode || "";

  $("#itemForm").reset();
  $("#foodSearchInput").value = "";
  $("#barcodeInput").value = currentBarcode;
  cancelSearch();

  const submitButton = $("#itemForm button[type='submit']");

  if (editingItem) {
    $("#modalTitle").textContent = "Editar alimento";
    submitButton.textContent = "Atualizar";
    fillForm(editingItem);
    $("#itemMealSelect").value = editingItem.meal;
  } else {
    $("#modalTitle").textContent = "Adicionar alimento";
    submitButton.textContent = "Guardar alimento";
    $("#itemMealSelect").value = meal;
    $("#itemQuantityInput").value = "100";
    $("#itemPriceInput").value = "0,00";
  }

  $("#mealPhoto").hidden = !!editingItem;
  resetMealPhoto();
  updateFavoriteButtonVisual(editingItem ? editingItem.name : "");
  renderHistoryPanel();

  const modal = $("#itemModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.addEventListener("keydown", handleModalKeydown);
  $("#foodSearchInput").focus();
}

async function closeModal() {
  cancelSearch();
  resetMealPhoto();
  document.removeEventListener("keydown", handleModalKeydown);
  try {
    await scanner.stop();
  } catch {
    // libertação da câmara falhou - o modal fecha de qualquer forma
  }
  const modal = $("#itemModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  editingItem = null;
  if (lastFocusedElement && typeof lastFocusedElement.focus === "function") lastFocusedElement.focus();
}

// Botão da câmara no Diário: abre a janela e pede logo a foto.
export function openMealPhoto() {
  openModal("snacks");
  pickMealPhoto();
}

// Total dos alimentos vistos na foto. Mudar a quantidade ajusta calorias e macros.
// `first`: a foto acabou de chegar. Depois disso, o preço e um nome escrito à mão ficam como estão.
function applyMealPhoto(total, first) {
  if (first) {
    fillForm(total);
    currentBarcode = "";
    $("#barcodeInput").value = "";
  } else {
    $("#itemQuantityInput").value = decimalToInput(total.quantity);
    if ($("#itemNameInput").value === mealPhotoName) $("#itemNameInput").value = total.name;
    fillNutrition(total);
    updateCalculatedPrice();
  }
  mealPhotoName = total.name;
  currentProductPer100g = per100gFromItem(total);
  updateFavoriteButtonVisual($("#itemNameInput").value.trim());
}

function fillNutrition(values) {
  $("#itemCaloriesInput").value = Math.round(values.calories);
  $("#itemProteinInput").value = decimalToInput(values.protein);
  $("#itemFatInput").value = decimalToInput(values.fat);
  $("#itemCarbsInput").value = decimalToInput(values.carbs);
}

function updateItemNutritionFromProduct() {
  if (!currentProductPer100g) return;
  const factor = Math.max(0, parseDecimal($("#itemQuantityInput").value, 100)) / 100;
  const scaled = key => {
    const value = currentProductPer100g[key] * factor;
    return Number.isFinite(value) ? value : 0;
  };
  fillNutrition({ calories: scaled("calories"), protein: scaled("protein"), fat: scaled("fat"), carbs: scaled("carbs") });
}

// Preenche o formulário com um produto (por 100 g) vindo da pesquisa ou do código de barras.
function applyProduct({ name, per100g, packageQuantity, barcode = "" }) {
  $("#itemNameInput").value = name;
  $("#itemQuantityInput").value = "100";
  $("#packageQuantityInput").value = packageQuantity ? decimalToInput(packageQuantity) : "";
  currentProductPer100g = per100g;
  currentBarcode = barcode;
  updateItemNutritionFromProduct();
  updateCalculatedPrice();
  updateFavoriteButtonVisual(name);
}

async function lookupBarcode(raw) {
  const rawValue = raw ?? $("#barcodeInput").value;
  const ean = String(rawValue).replace(/[^\d]/g, "");
  if (!ean) return;
  $("#barcodeInput").value = ean;
  const statusEl = $("#scannerStatus");
  statusEl.textContent = "A pesquisar...";
  try {
    const product = await fetchProductByEan(ean);
    if (!product) {
      showToast("Não encontrado.");
      statusEl.textContent = "EAN não encontrado.";
      return;
    }
    applyProduct({
      name: product.product_name || "Produto OFF",
      per100g: nutrimentsPer100g(product.nutriments),
      packageQuantity: packageQuantityOf(product),
      barcode: ean,
    });
    showToast("Macros preenchidos.");
    statusEl.textContent = "Encontrado!";
  } catch (err) {
    showToast(handleApiError(err));
    statusEl.textContent = "Falha na pesquisa.";
  }
}

// Fecha a lista e descarta respostas que ainda venham a caminho.
function cancelSearch() {
  clearTimeout(searchTimer);
  searchRequestId++;
  const resultList = $("#searchResults");
  resultList.replaceChildren();
  resultList.classList.remove("active");
}

function searchResultNode(food, tagText, tagClass) {
  const li = document.createElement("li");
  li.className = "search-result-item";

  const info = document.createElement("div");
  const strong = document.createElement("strong");
  strong.translate = false; // é um nome, não uma frase da app
  strong.textContent = food.name;
  const small = document.createElement("small");
  small.textContent = `${food.calories} kcal/100g`;
  info.append(strong, small);

  const tag = document.createElement("span");
  tag.className = `source-tag ${tagClass}`;
  tag.textContent = tagText;

  li.append(info, tag);
  li.addEventListener("click", () => {
    applyProduct({
      name: food.name,
      per100g: { calories: food.calories, protein: food.protein, fat: food.fat, carbs: food.carbs },
      packageQuantity: food.packageQuantity,
      barcode: food.barcode,
    });
    cancelSearch();
    $("#foodSearchInput").value = "";
    showToast("Alimento selecionado.");
  });
  return li;
}

const BRAND_LOADING = "A procurar também produtos de marca…";
const BRAND_OFFLINE = "Sem ligação à internet: os produtos de marca não aparecem.";
const BRAND_FAILED = "A Open Food Facts não respondeu. Tenta daqui a pouco.";
const NO_RESULTS = "Sem resultados. Preenche os valores em baixo: fica guardado e volta a aparecer nesta pesquisa.";
// As licenças da BLS (CC BY 4.0) e da Open Food Facts (ODbL) pedem que se diga a fonte.
const SOURCES = "Fontes: USDA, BLS 4.0 do Max Rubner-Institut (CC BY 4.0, adaptado) e Open Food Facts.";

function bindSearch() {
  $("#foodSearchInput").addEventListener("input", e => {
    cancelSearch();
    const query = e.target.value.trim();
    if (query.length < 2) return;
    const requestId = searchRequestId;
    const resultList = $("#searchResults");

    // Os teus e os genéricos aparecem logo, sem rede. Os de marca juntam-se por baixo, sem mudar a ordem.
    const local = searchLocalFoods(query, { items: state.items, history: state.history });
    const status = document.createElement("li");
    status.className = "search-note";
    status.setAttribute("role", "status");
    status.textContent = BRAND_LOADING;
    resultList.append(...local.map(f => (f.isOwn ? searchResultNode(f, "Teu", "own") : searchResultNode(f, "Genérico", "generic"))), status);
    resultList.scrollTop = 0;
    resultList.classList.add("active");

    searchTimer = setTimeout(async () => {
      let brands = [];
      let problem = "";
      try {
        brands = await searchOpenFoodFacts(query);
      } catch (err) {
        console.warn(handleApiError(err), err);
        problem = navigator.onLine ? BRAND_FAILED : BRAND_OFFLINE;
      }
      if (requestId !== searchRequestId) return; // já há uma pesquisa mais recente
      status.before(...brands.map(f => searchResultNode(f, f.source, "off")));
      if (local.length + brands.length > 0) {
        const credit = document.createElement("li");
        credit.className = "search-note";
        credit.textContent = SOURCES;
        status.after(credit);
      }
      if (problem) status.textContent = problem;
      else if (local.length + brands.length === 0) status.textContent = NO_RESULTS;
      else status.remove();
    }, 400);
  });
}

function readForm() {
  return {
    name: $("#itemNameInput").value.trim(),
    packageQuantity: parseDecimal($("#packageQuantityInput").value),
    packagePrice: parseDecimal($("#packagePriceInput").value),
    quantity: parseDecimal($("#itemQuantityInput").value),
    calories: Math.round(parseDecimal($("#itemCaloriesInput").value)),
    protein: parseDecimal($("#itemProteinInput").value),
    fat: parseDecimal($("#itemFatInput").value),
    carbs: parseDecimal($("#itemCarbsInput").value),
    price: parseDecimal($("#itemPriceInput").value),
    barcode: currentBarcode,
  };
}

function bindForm() {
  $("#packageQuantityInput").addEventListener("input", updateCalculatedPrice);
  $("#packagePriceInput").addEventListener("input", updateCalculatedPrice);

  $("#itemQuantityInput").addEventListener("input", () => {
    updateItemNutritionFromProduct();
    updateCalculatedPrice();
  });

  // Mudar calorias/macros à mão deixa de seguir o produto escolhido.
  ["#itemCaloriesInput", "#itemProteinInput", "#itemFatInput", "#itemCarbsInput"].forEach(selector => {
    $(selector).addEventListener("input", () => {
      currentProductPer100g = null;
    });
  });

  $("#itemNameInput").addEventListener("input", e => updateFavoriteButtonVisual(e.target.value.trim()));

  $("#favoriteToggleBtn").addEventListener("click", () => {
    const { quantity, ...template } = readForm();
    if (!template.name) {
      showToast("Dá primeiro um nome ao alimento.");
      return;
    }
    toggleFavorite(template);
    updateFavoriteButtonVisual(template.name);
    showToast(isFavorite(template.name) ? "Adicionado aos favoritos" : "Removido dos favoritos");
  });

  $("#itemForm").addEventListener("submit", e => {
    e.preventDefault();
    const data = { ...readForm(), meal: $("#itemMealSelect").value };

    if (editingItem) {
      updateItem(editingItem.id, { ...data, date: editingItem.date });
      showToast("Atualizado!");
    } else {
      addItem(data); // vai para o dia aberto no diário
      showToast("Guardado!");
    }
    closeModal();
  });
}

function bindModalChrome() {
  $("#closeModalButton").addEventListener("click", closeModal);
  $("#lookupBarcodeButton").addEventListener("click", () => lookupBarcode());
}

export function init() {
  renderMealSelectOptions();
  scanner.init();
  scanner.onDetected(code => lookupBarcode(code));
  initMealPhoto(applyMealPhoto);
  bindModalChrome();
  bindSearch();
  bindForm();
}

// Regra de 3 simples: preço da dose = preço da embalagem / qtd. embalagem × qtd. consumida.
function updateCalculatedPrice() {
  const packQtd = parseDecimal($("#packageQuantityInput").value);
  const packPrice = parseDecimal($("#packagePriceInput").value);
  const itemQtd = parseDecimal($("#itemQuantityInput").value);
  if (packQtd > 0 && packPrice > 0 && itemQtd > 0) {
    $("#itemPriceInput").value = decimalToInput((packPrice / packQtd) * itemQtd);
  }
}

// Atalhos com os últimos alimentos adicionados.
function renderHistoryPanel() {
  const panel = $("#historyPanel");
  panel.hidden = state.history.length === 0;

  panel.replaceChildren(...state.history.map(histItem => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pill history-pill";
    button.append(icon("clock"), histItem.name);
    button.addEventListener("click", () => {
      fillForm({ ...histItem, quantity: histItem.quantity || 100 });
      currentProductPer100g = per100gFromItem({ ...histItem, quantity: histItem.quantity || 100 });
      currentBarcode = histItem.barcode || "";
      updateFavoriteButtonVisual(histItem.name);
      updateCalculatedPrice();
      showToast("Preenchido a partir do histórico.");
    });
    return button;
  }));
}

function isFavorite(name) {
  return state.favorites.some(f => f.name === name);
}

function updateFavoriteButtonVisual(foodName) {
  const favBtn = $("#favoriteToggleBtn");
  const fav = Boolean(foodName) && isFavorite(foodName);
  favBtn.classList.toggle("is-favorite", fav);
  favBtn.setAttribute("aria-pressed", String(fav));
}
