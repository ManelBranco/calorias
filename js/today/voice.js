// voice.js
// Passa o que se diz para linhas que a escrita rápida já entende.
// spokenToText é puro; startListening usa o reconhecimento de voz do browser.

import { speechLang } from "../i18n.js";

const HOURS = { uma: 1, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12 };
const NUMBERS = { ...HOURS, um: 1, dois: 2, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100 };
const plain = w => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const HOUR = `(\\d{1,2}|${Object.keys(HOURS).join("|").replace("tres", "tr[eê]s")})`;
const hourValue = w => (/^\d/.test(w) ? Number(w) : HOURS[plain(w)]);

function withPeriod(h, period) {
  const p = plain(period ?? "");
  if ((p.includes("tarde") || p.includes("noite")) && h < 12) return h + 12;
  return h;
}

// "dentista terça às quatro e meia da tarde e depois comprar leite" -> duas linhas.
// Inglês e espanhol: o reconhecimento já escreve os números; só separa as ideias.
function otherLang(s, lang) {
  const joins = lang === "en" ? "and then|then|new line|next line" : "y luego|y despu[eé]s|luego|nueva l[ií]nea";
  return s.replace(/\b([ap])\.\s?m\.?/gi, "$1m")
    .split(new RegExp(`\\s*(?:[;\\n]|\\.(?=\\s|$)|,?\\s+(?:${joins})(?=\\s|$))\\s*`, "iu"))
    .map(x => x.replace(/^[\s,]+|[\s,]+$/g, ""))
    .filter(Boolean)
    .map(x => x.charAt(0).toUpperCase() + x.slice(1))
    .join("\n");
}

export function spokenToText(spoken, lang = "pt") {
  let s = String(spoken ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (lang !== "pt") return otherLang(s, lang);
  s = s.replace(/\bao meio[- ]dia\b/gi, "às 12h").replace(/(^|\s)(?:à|a) meia[- ]noite(?!\p{L})/giu, "$1às 00h00");
  // Horas com contexto: "às 16 horas", "às 9 e 30 da noite", "pelas três e meia"
  s = s.replace(
    new RegExp(`(^|\\s)(às|à|as|pelas|pela)\\s+${HOUR}(?:[:h](\\d{2}))?(?:\\s*(?:horas?|h))?(?:\\s+e\\s+(meia|um quarto|quinze|trinta|quarenta e cinco|[0-5]\\d)(?!\\d|\\s*(?:€|euros?))(?:\\s+minutos?)?)?(?:\\s+(da manhã|da tarde|da noite|da madrugada))?(?![\\p{L}\\d])`, "giu"),
    (whole, lead, prep, hour, min, extra, period) => {
      const h = withPeriod(hourValue(hour), period);
      if (!(h >= 0 && h <= 23)) return whole;
      const word = plain(extra ?? "");
      const m = min ?? ({ meia: "30", trinta: "30", "um quarto": "15", quinze: "15", "quarenta e cinco": "45" }[word] ?? (word || null));
      return `${lead}às ${h}h${m ?? (h < 7 ? "00" : "")}`;
    }
  );
  // "terça 16 horas" (a partir do meio-dia; "dormir 8 horas" é uma duração)
  s = s.replace(/(^|\s)(1[2-9]|2[0-3]) horas(?!\p{L})/giu, "$1$2h");
  // Valores: "sete euros e meio", "7 euros e 50 cêntimos"
  s = s.replace(new RegExp(`(^|\\s)(${Object.keys(NUMBERS).join("|").replace("tres", "tr[eê]s")})(?=\\s+euros?(?!\\p{L}))`, "giu"), (_, lead, w) => `${lead}${NUMBERS[plain(w)]}`);
  s = s.replace(/(\d+) euros? e (meio|\d{1,2})(?: c[eê]ntimos?)?(?![\p{L}\d])/giu, (_, n, c) => `${n},${c.toLowerCase() === "meio" ? "50" : c.padStart(2, "0")}€`);
  s = s.replace(/(\d+(?:[.,]\d{1,2})?) euros?(?!\p{L})/giu, "$1€");

  return s
    .split(/\s*(?:[;\n]|\.(?=\s|$)|,?\s+e depois(?!\s+d[eo](?!\p{L}))|,?\s+(?:e também|a seguir|nova linha))(?=\s|$)\s*/iu)
    .map(x => x.replace(/^[\s,]+|[\s,]+$/g, ""))
    .filter(Boolean)
    .map(x => x.charAt(0).toUpperCase() + x.slice(1))
    .join("\n");
}

const Recognition = () => globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
export const canListen = () => typeof Recognition() === "function";

// Uma frase de cada vez. Devolve a função que para de ouvir.
export function startListening({ onPartial, onDone, onError }) {
  const r = new (Recognition())();
  r.lang = speechLang;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let text = "";
  let failed = false;
  r.onresult = e => {
    text = Array.from(e.results, x => x[0].transcript).join(" ");
    onPartial(text);
  };
  r.onerror = e => {
    failed = true;
    onError(e.error);
  };
  r.onend = () => { if (!failed) onDone(text); };
  r.start();
  return () => r.stop();
}
