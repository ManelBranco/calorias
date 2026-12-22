// i18n.js
// Língua da app: português de Portugal, inglês ou espanhol.
// O texto está escrito em português no código e no HTML; nas outras línguas,
// cada frase que aparece no ecrã é trocada pela tradução (js/i18n/strings.js).
// Frases com partes que mudam ("Faltam {0} copos") servem de molde.

export const LANGS = ["pt", "en", "es"];
const LANG_KEY = "prumo-lang";
const OLD_STATE_KEY = "calorias-orcamento-state-v2";
const LOCALES = { pt: "pt-PT", en: "en-GB", es: "es-ES" };
const SPEECH = { pt: "pt-PT", en: "en-US", es: "es-ES" };

const inBrowser = typeof window !== "undefined" && typeof localStorage !== "undefined";

function read(key) {
  try { return inBrowser ? localStorage.getItem(key) : null; } catch { return null; }
}

// A língua do telemóvel ou do computador, se for uma das três; senão inglês.
export function systemLang(list = inBrowser ? navigator.languages ?? [navigator.language] : []) {
  for (const tag of list) {
    const base = String(tag || "").toLowerCase().slice(0, 2);
    if (LANGS.includes(base)) return base;
  }
  return "en";
}

function pickLang() {
  if (!inBrowser) return "pt";
  const saved = read(LANG_KEY);
  if (LANGS.includes(saved)) return saved;
  // Quem já usava a app antes de haver línguas continua em português.
  if (read(OLD_STATE_KEY)) {
    try { localStorage.setItem(LANG_KEY, "pt"); } catch { /* sem espaço: fica só nesta visita */ }
    return "pt";
  }
  return systemLang();
}

export const lang = pickLang();
export const locale = LOCALES[lang];
export const speechLang = SPEECH[lang];
// Primeira vez neste aparelho: o arranque começa pela escolha da língua.
export const needsLangChoice = inBrowser && !LANGS.includes(read(LANG_KEY));

export function setLang(next) {
  if (!LANGS.includes(next)) return;
  localStorage.setItem(LANG_KEY, next);
}

// ---------- Dicionário ----------

const exact = new Map();
const templates = new Map();
const patterns = [];
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// rows: [[pt, en, es], ...]; um quarto valor "t" = molde só para t() (genérico demais para o ecrã).
export function useStrings(rows, target = lang) {
  exact.clear();
  templates.clear();
  patterns.length = 0;
  const col = LANGS.indexOf(target);
  if (col <= 0) return;
  for (const row of rows) {
    const [pt] = row;
    const out = row[col];
    if (!pt || !out) continue;
    if (row[3] === "t") {
      templates.set(pt, out);
    } else if (/\{\d+\}/.test(pt)) {
      const pieces = pt.split(/\{\d+\}/);
      const order = [...pt.matchAll(/\{(\d+)\}/g)].map(m => Number(m[1]));
      const source = `^${pieces.map(escapeRe).join("(.+?)")}$`;
      // O pedaço fixo mais comprido filtra depressa as frases que não servem.
      const hint = pieces.reduce((a, b) => (b.length > a.length ? b : a), "");
      templates.set(pt, out);
      patterns.push({ re: new RegExp(source, "s"), order, out, hint, size: pt.length });
    } else {
      exact.set(pt, out);
    }
  }
  // Moldes mais específicos primeiro.
  patterns.sort((a, b) => b.size - a.size);
}

const fill = (text, values) => text.replace(/\{(\d+)\}/g, (_, i) => values[i] ?? "");

function translateCore(s, depth = 0) {
  const hit = exact.get(s);
  if (hit !== undefined) return hit;
  if (depth > 2 || patterns.length === 0) return s;
  for (const p of patterns) {
    if (p.hint && !s.includes(p.hint)) continue;
    const m = p.re.exec(s);
    if (!m) continue;
    const values = [];
    p.order.forEach((index, k) => { values[index] = translateCore(m[k + 1], depth + 1); });
    return fill(p.out, values);
  }
  return s;
}

// Traduz uma frase do ecrã, mantendo os espaços das pontas.
export function translateText(text) {
  if (exact.size === 0 && patterns.length === 0) return text;
  const s = String(text);
  const core = s.trim();
  if (!core || !/\p{L}/u.test(core)) return s;
  const out = translateCore(core.replace(/\s+/g, " "));
  if (out === core) return s;
  const lead = s.slice(0, s.indexOf(core[0]));
  const tail = s.slice(s.lastIndexOf(core[core.length - 1]) + 1);
  return lead + out + tail;
}

// Para texto que não passa pelo ecrã (avisos, notificações, gráficos).
export function t(pt, ...values) {
  const out = templates.get(pt) ?? translateText(pt);
  return values.length ? fill(out, values) : out;
}

// ---------- Ecrã ----------

const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const SKIP = "script, style, textarea, [translate='no'], [contenteditable]";

// O que já foi traduzido não volta a passar (uma tradução pode parecer português).
const done = new WeakMap();

function translateNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP) || done.get(node) === node.nodeValue) return;
    const out = translateText(node.nodeValue);
    if (out !== node.nodeValue) node.nodeValue = out;
    done.set(node, out);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.closest(SKIP)) return;
  translateAttrs(node);
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateNode(n);
    else translateAttrs(n);
  }
}

function translateAttrs(el) {
  for (const name of ATTRS) {
    const value = el.getAttribute(name);
    if (!value || el.dataset[`i18n${name.replace("-", "")}`] === value) continue;
    const out = translateText(value);
    if (out !== value) el.setAttribute(name, out);
    el.dataset[`i18n${name.replace("-", "")}`] = out;
  }
}

export function startTranslating(root = document.documentElement) {
  if (lang === "pt" || !inBrowser) return;
  document.documentElement.lang = locale;
  document.title = translateText(document.title);
  translateNode(document.body);
  // Gráficos: os nomes das barras e das séries são desenhados no canvas, fora do DOM.
  const tr = v => (typeof v === "string" ? translateText(v) : v);
  window.Chart?.register({
    id: "prumoLang",
    beforeUpdate(chart) {
      const d = chart.data;
      if (Array.isArray(d.labels)) d.labels = d.labels.map(tr);
      d.datasets?.forEach(s => { s.label = tr(s.label); });
    },
  });
  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === "characterData") translateNode(r.target);
      else if (r.type === "attributes") translateAttrs(r.target);
      else r.addedNodes.forEach(translateNode);
    }
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

if (inBrowser && lang !== "pt") {
  const { default: rows } = await import("./i18n/strings.js");
  useStrings(rows);
}

// ---------- Nomes de dias e meses ----------

export const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);
// Domingo primeiro (como Date.getDay()); sem o ponto das abreviaturas.
export function dayNames(style = "long") {
  const f = new Intl.DateTimeFormat(locale, { weekday: style });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 0, 4 + i)).replace(/\.$/, ""));
}
export function monthNames(style = "long") {
  const f = new Intl.DateTimeFormat(locale, { month: style });
  return Array.from({ length: 12 }, (_, i) => f.format(new Date(2026, i, 15)).replace(/\.$/, ""));
}
