// quickCapture.js
// Lê uma frase escrita à mão e decide onde ela pertence: agenda, lista ou dinheiro.
// Puro (sem DOM nem estado), para ser testado com node --test.
// Na dúvida fica em "Não esquecer": nunca se perde uma linha.

import { addDays, parseLocalDate, toLocalDateString } from "../utils.js";
import { parseMoneyText } from "../money/moneyAmount.js";
import { toCaptureText, LOOSE_WORDS } from "./captureLang.js";

const MAX_TEXT = 200;
const WEEKDAYS = { domingo: 0, dom: 0, segunda: 1, seg: 1, terca: 2, ter: 2, quarta: 3, qua: 3, quinta: 4, qui: 4, sexta: 5, sex: 5, sabado: 6, sab: 6 };
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTH_RE = "janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez";

const EXPENSE_WORDS = {
  alimentacao: "almoco|jantar|lanche|cafe|cafes|supermercado|continente|pingo doce|lidl|aldi|mercadona|comida|pizza|restaurante|cantina|padaria|pequeno almoco"
    + "|lunch|dinner|breakfast|coffee|groceries|supermarket|food|restaurant|snack|bakery|cena|desayuno|almuerzo|merienda|panaderia",
  casa: "renda|luz|agua|internet|gas|eletricidade|condominio|rent|electricity|alquiler|electricidad|comunidad",
  transportes: "gasolina|gasoleo|combustivel|uber|bolt|taxi|autocarro|comboio|metro|portagem|portagens|estacionamento|passe"
    + "|petrol|fuel|diesel|bus|train|tube|toll|tolls|parking|autobus|tren|peaje|peajes|aparcamiento|abono|combustible",
  lazer: "cinema|bar|copos|festa|concerto|jogo|netflix|spotify|discoteca|viagem|movies|drinks|party|concert|game|club|trip|cine|fiesta|concierto|juego|viaje|copas",
  saude: "farmacia|medico|medica|dentista|ginasio|consulta|medicamentos|pharmacy|doctor|dentist|gym|medicine|gimnasio|medicinas",
  estudos: "propina|propinas|livro|livros|fotocopias|curso|caderno|tuition|book|books|course|notebook|libro|libros|cuaderno|matricula",
  compras: "roupa|sapatilhas|sapatos|camisola|calcas|prenda|prendas|telemovel|clothes|shoes|trainers|sweater|present|gift|phone|ropa|zapatos|zapatillas|regalo|movil",
};

// Minúsculas e sem acentos, com o mesmo comprimento (os índices servem no texto original).
function fold(text) {
  return Array.from(text, c => {
    const base = c.normalize("NFD")[0].toLowerCase();
    return base.length === c.length ? base : c;
  }).join("");
}

const pad = n => String(n).padStart(2, "0");

function validDate(y, m, d) {
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? toLocalDateString(date) : null;
}

// Próxima data com este dia e mês (este ano ou o seguinte).
function nextDate(day, month, today) {
  const y = Number(today.slice(0, 4));
  const thisYear = validDate(y, month, day);
  return thisYear && thisYear >= today ? thisYear : validDate(y + 1, month, day);
}

function findTime(s) {
  const m = /(?:^|\s)((?:as|pelas|a)\s+)?(\d{1,2})(?:(?:h|:)([0-5]\d)|h)(?![\w:])/.exec(s)
    || /(?:^|\s)((?:as|pelas)\s+)(\d{1,2})(?![\w:/.,]|\s*(?:€|eur))/.exec(s);
  if (!m) return null;
  const h = Number(m[2]);
  // "estudar 2h" é uma duração; "às 2h" é uma hora.
  if (h > 23 || (h < 7 && !m[1] && !m[3])) return null;
  return { time: `${pad(h)}:${m[3] || "00"}`, start: m.index, end: m.index + m[0].length };
}

function findDate(s, today, time, nowTime) {
  const hit = (m, date) => (date ? { date, start: m.index, end: m.index + m[0].length } : null);
  let m;
  if ((m = /(?:^|\s)depois de amanha(?!\w)/.exec(s))) return hit(m, addDays(today, 2));
  if ((m = /(?:^|\s)amanha(?!\w)/.exec(s))) return hit(m, addDays(today, 1));
  if ((m = /(?:^|\s)hoje(?!\w)/.exec(s))) return hit(m, today);
  if ((m = /(?:^|\s)ontem(?!\w)/.exec(s))) return hit(m, addDays(today, -1));

  if ((m = /(?:^|\s)(?:(?:no\s+)?dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\w/]|\s*(?:kg|g|l|litros?|de)(?!\w))/.exec(s))) {
    const found = hit(m, m[3] ? validDate(Number(m[3]), Number(m[2]), Number(m[1])) : nextDate(Number(m[1]), Number(m[2]), today));
    if (found) return found;
  }
  if ((m = new RegExp(`(?:^|\\s)(?:(?:no\\s+)?dia\\s+)?(\\d{1,2})\\s+(?:de\\s+)?(${MONTH_RE})(?!\\w)`).exec(s))) {
    const found = hit(m, nextDate(Number(m[1]), MONTHS.indexOf(m[2].slice(0, 3)) + 1, today));
    if (found) return found;
  }
  if ((m = /(?:^|\s)(?:no\s+)?dia\s+(\d{1,2})(?![\w/])/.exec(s))) {
    const [y, mo] = today.split("-").map(Number);
    for (let i = 0; i < 3; i++) {
      const first = new Date(y, mo - 1 + i, 1);
      const date = validDate(first.getFullYear(), first.getMonth() + 1, Number(m[1]));
      if (date && date >= today) return hit(m, date);
    }
  }

  // Dias da semana. "ter", "segunda via" e afins não são datas: exige contexto.
  const after = "(?=\\s*$|\\s+(?:as|pelas|a)\\s|\\s+\\d|\\s+(?:de manha|a tarde|a noite))";
  const day = (m = /(?:^|\s)(?:(?:na|no|esta|este|proxima|proximo)\s+)+(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:[- ]feira)?(?!\w)(?!\s+(?:via|vez|parte|dose))/.exec(s))
    || (m = /(?:^|\s)(segunda|terca|quarta|quinta|sexta)[- ]feira(?!\w)/.exec(s))
    || (m = /(?:^|\s)(sabado|domingo)(?!\w)/.exec(s))
    || (m = new RegExp(`(?:^|\\s)(segunda|terca|quarta|quinta|sexta|seg|ter|qua|qui|sex|sab|dom)(?!\\w)${after}`).exec(s))
    || (m = /^(segunda|terca|quarta|quinta|sexta)(?=\s)(?!\s+(?:via|vez|parte|dose|mao))/.exec(s));
  if (day) {
    let diff = (WEEKDAYS[day[1]] - parseLocalDate(today).getDay() + 7) % 7;
    // No próprio dia só vale hoje se a hora ainda não passou.
    if (diff === 0 && !(time && time > nowTime)) diff = 7;
    return hit(day, addDays(today, diff));
  }
  return null;
}

function findAmount(s) {
  const n = "(\\d+(?:\\.\\d{3})*(?:[.,]\\d{1,2})?)";
  const m = new RegExp(`(?:^|\\s)${n}\\s*(?:€|euros?(?!\\w)|eur(?!\\w))`).exec(s) || new RegExp(`(?:^|\\s)€\\s*${n}`).exec(s);
  if (!m) return null;
  const amount = parseMoneyText(m[1]);
  return Number.isNaN(amount) ? null : { amount, start: m.index, end: m.index + m[0].length };
}

// Tira do texto os pedaços já entendidos e as preposições que ficam soltas nas pontas.
function clean(text, ranges) {
  let out = text;
  [...ranges].sort((a, b) => b.start - a.start).forEach(r => { out = `${out.slice(0, r.start)} ${out.slice(r.end)}`; });
  out = out.replace(/\s+/g, " ").trim()
    .replace(new RegExp(`(?:\\s+(?:em|no|na|de|do|da|às|as|a|para|com|por|${LOOSE_WORDS}))+$`, "i"), "")
    .replace(new RegExp(`^(?:(?:em|no|na|de|do|da|às|para|${LOOSE_WORDS})\\s+)+`, "i"), "")
    .replace(/^[\s,;:·-]+|[\s,;:·-]+$/g, "");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

const INCOME_WORDS = "salario|ordenado|mesada|salary|wage|wages|allowance|sueldo|nomina|paga";
const hasWord = (s, words) => new RegExp(`(?:^|[^\\w])(?:${words})(?!\\w)`).test(s);

export function parseLine(line, now = new Date(), lang = "pt") {
  const text = toCaptureText(String(line ?? "").replace(/^[\s•*-]+/, "").replace(/\s+/g, " ").trim(), lang).slice(0, MAX_TEXT);
  if (!text) return null;
  const s = fold(text);
  const today = toLocalDateString(now);
  const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

  const time = findTime(s);
  const when = findDate(s, today, time?.time, nowTime);
  const money = findAmount(s);
  const shopping = /^(?:comprar|compras?)(?::|\s)\s*/.exec(s);
  const todo = /^(?:pagar|levantar|transferir|devolver|pedir|cobrar)\s/.test(s);

  // Dinheiro: só com valor em euros e quando já aconteceu (o futuro é uma tarefa).
  if (money && !shopping && !todo && !(when && when.date > today)) {
    const verb = /^(?:gastei|paguei|recebi|ganhei|comprei)(?=\s)/.exec(s);
    const income = /^(?:recebi|ganhei)\s/.test(s) || hasWord(s, INCOME_WORDS);
    const note = clean(text, [money, ...(when ? [when] : []), ...(verb ? [{ start: 0, end: verb[0].length }] : [])]);
    let category;
    if (income) category = hasWord(s, INCOME_WORDS) ? "salario" : hasWord(s, "bolsa|grant|scholarship|beca") ? "bolsa" : "outros_receita";
    else category = Object.keys(EXPENSE_WORDS).find(k => hasWord(s, EXPENSE_WORDS[k])) ?? "outros";
    return { kind: income ? "income" : "expense", amount: money.amount, category, note: note || null, date: when?.date ?? today };
  }

  // "Ontem" só faz sentido para dinheiro; numa tarefa fica no texto.
  const day = when && when.date >= today ? when : null;
  const ranges = [time, day].filter(Boolean);
  const date = day?.date ?? (time ? (time.time > nowTime ? today : addDays(today, 1)) : null);
  const startTime = time?.time ?? null;

  if (shopping) {
    const item = clean(text, [...ranges, { start: 0, end: shopping[0].length }]);
    if (item) return { kind: "list", slug: "compras", text: item, dueDate: date, dueTime: startTime };
  }
  const title = clean(text, ranges) || text;
  if (date) return { kind: "entry", title, date, startTime };
  return { kind: "list", slug: "nao_esquecer", text: title, dueDate: null, dueTime: null };
}

// Uma ideia por linha (máx. 20 de cada vez).
export function parseCapture(text, now = new Date(), lang = "pt") {
  return String(text ?? "").split(/\r?\n/).map(l => parseLine(l, now, lang)).filter(Boolean).slice(0, 20);
}
