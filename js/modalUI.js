import { state, addItem, updateItem, MEALS, toggleFavorite } from "./state.js";
import { searchFoodCombined, fetchProductByEan, handleApiError, nutrimentsPer100g, packageQuantityOf } from "./api.js";
import * as scanner from "./scanner.js";
import { parseDecimal, decimalToInput, showToast } from "./utils.js";
import { icon } from "./icons.js";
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
  const resultList = $("#searchResults");
  resultList.replaceChildren();
  resultList.classList.remove("active");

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
function applyMealPhoto(total) {
  fillForm(total);
  currentProductPer100g = per100gFromItem(total);
  currentBarcode = "";
  $("#barcodeInput").value = "";
  updateFavoriteButtonVisual(total.name);
}

function updateItemNutritionFromProduct() {
  if (!currentProductPer100g) return;
  const factor = Math.max(0, parseDecimal($("#itemQuantityInput").value, 100)) / 100;
  const scaled = key => {
    const value = currentProductPer100g[key] * factor;
    return Number.isFinite(value) ? value : 0;
  };
  $("#itemCaloriesInput").value = Math.round(scaled("calories"));
  $("#itemProteinInput").value = decimalToInput(scaled("protein"));
  $("#itemFatInput").value = decimalToInput(scaled("fat"));
  $("#itemCarbsInput").value = decimalToInput(scaled("carbs"));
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

function renderSearchResults(results) {
  const resultList = $("#searchResults");
  resultList.replaceChildren();

  if (results.length === 0) {
    const li = document.createElement("li");
    li.className = "search-result-item";
    li.textContent = "Sem resultados.";
    resultList.append(li);
    resultList.classList.add("active");
    return;
  }

  results.forEach(food => {
    const li = document.createElement("li");
    li.className = "search-result-item";

    const info = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = food.name;
    const small = document.createElement("small");
    small.textContent = `${food.calories} kcal/100g`;
    info.append(strong, small);

    const tag = document.createElement("span");
    tag.className = `source-tag ${food.isLocal ? "insa" : "off"}`;
    tag.textContent = food.source;

    li.append(info, tag);
    li.addEventListener("click", () => {
      applyProduct({
        name: food.name,
        per100g: { calories: food.calories, protein: food.protein, fat: food.fat, carbs: food.carbs },
        packageQuantity: food.packageQuantity,
      });
      resultList.classList.remove("active");
      $("#foodSearchInput").value = "";
      showToast("Alimento selecionado.");
    });
    resultList.append(li);
  });
  resultList.classList.add("active");
}

function bindSearch() {
  $("#foodSearchInput").addEventListener("input", e => {
    clearTimeout(searchTimer);
    const query = e.target.value;
    const resultList = $("#searchResults");
    if (query.length < 2) {
      searchRequestId++; // ignora respostas de pesquisas anteriores
      resultList.classList.remove("active");
      return;
    }
    searchTimer = setTimeout(async () => {
      const requestId = ++searchRequestId;
      $("#scannerStatus").textContent = "A pesquisar no INSA e Open Food Facts...";
      try {
        const results = await searchFoodCombined(query);
        // Uma pesquisa mais recente já foi feita: esta resposta chegou tarde.
        if (requestId === searchRequestId) renderSearchResults(results);
      } catch (err) {
        showToast(handleApiError(err));
      }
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
