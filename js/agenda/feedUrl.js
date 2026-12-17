import { isSafeFeedUrl } from "../../supabase/functions/horario/safeUrl.js";

// feedUrl.js
// Normalização do link do calendário (só importa safeUrl.js, sem dependências do browser: testável em Node).
// O link é um segredo: nunca é registado nem mostrado.

export const MAX_FEED_URL_LENGTH = 2000;

// Aparar, webcal:// -> https://, e só aceitar https dentro do limite; senão null.
export function normalizeFeedUrl(input) {
  if (typeof input !== "string") return null;
  let url = input.trim();
  if (/^webcal:\/\//i.test(url)) url = "https://" + url.slice("webcal://".length);
  if (url.length > MAX_FEED_URL_LENGTH || !/^https:\/\/\S+$/i.test(url)) return null;
  return "https://" + url.slice("https://".length);
}

// true se o link é https e aponta para um sítio público na internet.
export function isPublicFeedUrl(url) {
  const clean = normalizeFeedUrl(url);
  return clean !== null && isSafeFeedUrl(clean);
}
