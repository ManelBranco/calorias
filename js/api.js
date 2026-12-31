import { rankFoods } from "./food/foodSearch.js";

export const OPEN_FOOD_FACTS_FIELDS = [
  "product_name", "generic_name", "brands", "quantity", "product_quantity", "serving_size", "nutriments", "nutrition_grades", "image_front_url"
].join(",");

const REQUEST_TIMEOUT_MS = 10000;

export function handleApiError(error) {
  if (error?.name === "AbortError") return "Falha na rede: o pedido demorou demasiado tempo.";
  if (error instanceof TypeError) return "Falha na rede. Verifica a tua ligação.";
  if (error?.status) return "API indisponível. Tenta novamente mais tarde.";
  return "Ocorreu um erro inesperado.";
}

async function fetchWithTimeout(url, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      const error = new Error("Resposta inválida da API.");
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

function isValidNutriments(nutriments) {
  return nutriments && typeof nutriments === "object";
}

// Valores por 100 g/ml a partir dos "nutriments" da Open Food Facts.
// Alguns produtos só têm energia em kJ: converte para kcal (1 kcal = 4,184 kJ).
export function nutrimentsPer100g(nutriments) {
  const nut = isValidNutriments(nutriments) ? nutriments : {};
  const kcal = Number(nut["energy-kcal_100g"]);
  const kj = Number(nut["energy-kj_100g"] ?? nut["energy_100g"]);
  return {
    calories: Math.round(kcal > 0 ? kcal : kj > 0 ? kj / 4.184 : 0),
    protein: Number(nut.proteins_100g) || 0,
    fat: Number(nut.fat_100g) || 0,
    carbs: Number(nut.carbohydrates_100g) || 0,
  };
}

// Quantidade da embalagem (g/ml) a partir de product_quantity ou do texto "quantity" (ex.: "500 g").
export function packageQuantityOf(product) {
  const fromNumber = Number(product?.product_quantity);
  if (fromNumber > 0) return fromNumber;
  const fromText = parseFloat(String(product?.quantity ?? "").replace(",", "."));
  return fromText > 0 ? fromText : null;
}

// As marcas vêm como ["xx:pingo-doce", "xx:sonae"]: fica só a primeira, "pingo doce".
export function brandLabel(brands) {
  const list = Array.isArray(brands) ? brands : brands ? [brands] : [];
  return list.map(b => String(b).replace(/^[a-z]{2}:/, "").replace(/-/g, " ").trim()).find(Boolean) ?? "";
}

const hasEnergy = nut => ["energy-kcal_100g", "energy-kj_100g", "energy_100g"].some(k => nut[k] != null && nut[k] !== "");

// Produtos com nome e energia, no formato da pesquisa.
export function parseOffHits(hits) {
  return (Array.isArray(hits) ? hits : [])
    .filter(p => typeof p?.product_name === "string" && p.product_name.trim() && isValidNutriments(p.nutriments) && hasEnergy(p.nutriments))
    .map(p => {
      const brand = brandLabel(p.brands);
      return {
        name: p.product_name.trim(),
        ...nutrimentsPer100g(p.nutriments),
        source: brand ? `OFF - ${brand}` : "Open Food Facts",
        packageQuantity: packageQuantityOf(p),
      };
    });
}

// Produtos de marca, pelo serviço de pesquisa da Open Food Facts (o antigo search.pl falha muitas vezes com 503).
// Lança erro se não houver resposta, para o ecrã poder dizer porquê.
export async function searchOpenFoodFacts(query) {
  const fields = "product_name,brands,quantity,product_quantity,nutriments";
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(query.trim())}&langs=pt&page_size=20&fields=${fields}`;
  const foods = parseOffHits((await fetchWithTimeout(url))?.hits);
  const matches = rankFoods(foods, query);
  return (matches.length ? matches : foods).slice(0, 8);
}

export async function fetchProductByEan(barcode) {
  if (!barcode) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${OPEN_FOOD_FACTS_FIELDS}`;
  const data = await fetchWithTimeout(url);

  if (data?.status === 1 && data.product && isValidNutriments(data.product.nutriments)) {
    return data.product;
  }
  return null;
}
