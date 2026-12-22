// captureLang.js
// A escrita rápida entende inglês e espanhol: antes de ler a frase, troca as
// palavras de data e hora pelas portuguesas que quickCapture.js já conhece.
// Só troca o que vai ser tirado do texto, para o título ficar na língua da pessoa.

const pad = n => String(n).padStart(2, "0");
const B = "(?<![\\p{L}\\d])"; // início de palavra (com acentos)
const E = "(?![\\p{L}\\d])"; // fim de palavra
const re = (source, flags = "giu") => new RegExp(source, flags);

const PT_MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const PT_DAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

const EN = {
  months: ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"],
  days: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
  verbs: [["spent", "gastei"], ["paid", "paguei"], ["got paid", "recebi"], ["received", "recebi"], ["earned", "ganhei"], ["bought", "comprei"],
    ["buy", "comprar"], ["shopping", "compras"], ["pay", "pagar"], ["withdraw", "levantar"], ["transfer", "transferir"], ["return", "devolver"], ["ask for", "pedir"]],
};
const ES = {
  months: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
  days: ["domingo", "lunes", "martes", "mi[eé]rcoles", "jueves", "viernes", "s[aá]bado"],
  verbs: [["gast[eé]", "gastei"], ["pagu[eé]", "paguei"], ["recib[ií]", "recebi"], ["cobr[eé]", "recebi"], ["gan[eé]", "ganhei"], ["compr[eé]", "comprei"], ["sacar", "levantar"]],
};

// Hora a 24 h, com "pm"/"tarde"/"noche".
function hour(h, min, period) {
  let n = Number(h);
  const p = String(period || "").toLowerCase().replace(/\./g, "");
  if ((p === "pm" || p.includes("tarde") || p.includes("noche")) && n < 12) n += 12;
  if (p === "am" && n === 12) n = 0;
  if (n > 23) return null;
  return `às ${pad(n)}h${min ? pad(min) : ""}`;
}

function verbsFirst(s, verbs) {
  for (const [from, to] of verbs) {
    const m = re(`^${from}${E}`, "iu").exec(s);
    if (m) return to + s.slice(m[0].length);
  }
  return s;
}

function english(s) {
  s = s.replace(/\b([ap])\.\s?m\.?/gi, "$1m");
  s = s.replace(re(`${B}(?:at\\s+)?(?:noon|midday)${E}`), "às 12h").replace(re(`${B}(?:at\\s+)?midnight${E}`), "às 00h00");
  s = s.replace(re(`${B}(?:at\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)${E}`), (w, h, m, p) => hour(h, m, p) ?? w);
  s = s.replace(re(`${B}at\\s+(\\d{1,2})(?:[:.](\\d{2}))?${E}(?!\\s*(?:€|eur|%))`), (w, h, m) => hour(h, m) ?? w);
  s = s.replace(re(`${B}(?:the\\s+)?day after tomorrow${E}`), "depois de amanhã")
    .replace(re(`${B}tomorrow${E}`), "amanhã")
    .replace(re(`${B}(?:today|tonight)${E}`), "hoje")
    .replace(re(`${B}yesterday${E}`), "ontem");
  s = s.replace(re(`${B}(?:(?:on|next|this)\\s+)*(${EN.days.join("|")})${E}`), (_, d) => PT_DAYS[EN.days.indexOf(d.toLowerCase())]);
  const months = EN.months.join("|");
  s = s.replace(re(`${B}(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${months})${E}`), (_, d, m) => `${d} de ${PT_MONTHS[EN.months.indexOf(m.toLowerCase())]}`)
    .replace(re(`${B}(${months})\\s+(\\d{1,2})(?:st|nd|rd|th)?${E}`), (_, m, d) => `${d} de ${PT_MONTHS[EN.months.indexOf(m.toLowerCase())]}`);
  return verbsFirst(s, EN.verbs);
}

function spanish(s) {
  s = s.replace(re(`${B}(?:a\\s+)?(?:las\\s+)?(?:doce del )?mediod[ií]a${E}`), "às 12h").replace(re(`${B}(?:a\\s+)?(?:la\\s+)?medianoche${E}`), "às 00h00");
  s = s.replace(re(`${B}a\\s+las?\\s+(\\d{1,2})(?:[:.h](\\d{2}))?(?:\\s+y\\s+(media|cuarto))?(?:\\s+(de la ma[nñ]ana|de la tarde|de la noche|de la madrugada))?${E}`),
    (w, h, m, extra, p) => hour(h, m ?? (extra ? (extra.toLowerCase() === "media" ? "30" : "15") : null), p) ?? w);
  s = s.replace(re(`${B}pasado\\s+ma[nñ]ana${E}`), "depois de amanhã")
    .replace(re(`(?<!(?:por|de)\\s+la\\s+|esta\\s+)${B}ma[nñ]ana${E}`), "amanhã")
    .replace(re(`${B}(?:hoy|esta noche)${E}`), "hoje")
    .replace(re(`${B}ayer${E}`), "ontem");
  const days = ES.days;
  s = s.replace(re(`${B}(?:(?:el|este|pr[oó]ximo)\\s+)*(${days.join("|")})${E}`), (_, d) => PT_DAYS[days.findIndex(x => re(`^${x}$`, "iu").test(d))]);
  s = s.replace(re(`${B}(\\d{1,2})\\s+de\\s+(${ES.months.join("|")})${E}`), (_, d, m) => `${d} de ${PT_MONTHS[ES.months.indexOf(m.toLowerCase())]}`);
  return verbsFirst(s, ES.verbs);
}

export function toCaptureText(text, lang = "pt") {
  if (lang === "en") return english(text);
  if (lang === "es") return spanish(text);
  return text;
}

// Palavras que ficam soltas nas pontas depois de tirar a data e a hora.
export const LOOSE_WORDS = "on|at|the|for|by|next|this|el|la|los|las|en|para|con|del|a las";
