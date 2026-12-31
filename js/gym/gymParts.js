// gymParts.js
// Peças do Ginásio usadas em mais do que um ecrã: corpo, barras de séries e textos.
// O HTML é montado em texto: tudo o que a pessoa escreve passa por esc().

import { GROUPS as RAW, EQUIP as RAW_EQUIP, exercise } from "./gymData.js";
import { BODY } from "./gymBody.js";
import { groupSets, load, num, plural } from "./gymModel.js";
import { doneLogs } from "./gymState.js";
import { state } from "../state.js";
import { locale, lang, t } from "../i18n.js";
import { parseLocalDate, escapeHtml, todayLocal } from "../utils.js";
import { DAY_LONG, DAY_SHORT } from "../run/runFormat.js";

export const $ = s => document.querySelector(s);
export const esc = escapeHtml;
export const ico = n => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${n}"></use></svg>`;
export const GROUPS = RAW.map(g => ({ ...g, name: t(g.name), muscles: g.muscles.map(m => ({ ...m, pt: m.name, name: t(m.name) })) }));
export const EQUIP = Object.fromEntries(Object.entries(RAW_EQUIP).map(([k, v]) => [k, t(v)]));
export const MUSCLE = Object.fromEntries(GROUPS.flatMap(g => g.muscles.map(m => [m.id, { ...m, g }])));
export const DAYS = DAY_SHORT;
export const LONG = lang === "en" ? DAY_LONG : DAY_LONG.map(d => d.toLowerCase());
export const nameOf = id => { const e = exercise(id); return lang === "pt" ? e.name : e.en; };
export const sets = n => plural(n, "série", "séries");
export const cap1 = s => s && s[0].toUpperCase() + s.slice(1);

export const done = () => doneLogs(todayLocal());
export const workouts = () => state.gym.workouts;
export const goals = () => state.gym.prefs.goals;
export const notes = () => state.gym.prefs.notes;
export const isPrio = id => state.gym.prefs.prio.includes(id);
export const at = d => parseLocalDate(d.date);
export const short = d => d.toLocaleDateString(locale, { day: "numeric", month: "short" }).replace(/ de /g, " ").replace(".", "");
const headLabel = m => (["triceps", "biceps"].includes(m.g.id) && !["brachialis"].includes(m.id) ? m.g.name : m.name);
const level = v => (!v ? 0 : v < 3 ? 1 : v < 6 ? 2 : v < 10 ? 3 : 4);
export { level, headLabel };

/* Corpo: cada região é desenhada de um lado e espelhada para o outro. */
export function body(view, v, { tap, only, sel, label = "" } = {}) {
  const inG = id => !only || MUSCLE[id].g.id === only;
  const parts = BODY[view].regions.map(r => {
    const p = `<path d="${r.d}"${r.clip ? ` clip-path="url(#gym-${r.clip})"` : ""}/>`;
    const two = `${p}<g transform="translate(400.3 0) scale(-1 1)">${p}</g>`;
    return MUSCLE[r.id] ? `<g class="m l${level(v[r.id])}${inG(r.id) ? "" : " dim"}${sel === r.id ? " sel" : ""}" data-m="${r.id}">${two}</g>` : `<g class="n">${two}</g>`;
  }).join("");
  return `<svg class="b" viewBox="4 22 392 974" role="img" aria-label="${esc(label)}"${tap ? " data-tap" : ""}><path class="sil" d="${BODY[view].outline}"/>${parts}</svg>`;
}
export function bodies(v, o = {}) {
  const top = Object.entries(v).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => MUSCLE[m].g.id === "triceps" || MUSCLE[m].g.id === "biceps" ? MUSCLE[m].g.name.toLowerCase() : MUSCLE[m].name.toLowerCase());
  const l = top.length ? t("Mais trabalhados: {0}", [...new Set(top)].join(", ")) : t("Ainda sem músculos trabalhados");
  return `<div class="bodies"><figure>${body("front", v, { ...o, label: `${t("Corpo de frente.")} ${l}` })}${o.cap ? "<figcaption>Frente</figcaption>" : ""}</figure><figure>${body("back", v, { ...o, label: `${t("Corpo de costas.")} ${l}` })}${o.cap ? "<figcaption>Costas</figcaption>" : ""}</figure></div>`;
}
// Aproxima o desenho à zona do grupo.
export function crop(root, g) {
  root.querySelectorAll(".b").forEach(svg => {
    const bs = g.muscles.flatMap(m => [...svg.querySelectorAll(`[data-m="${m.id}"]`)]).map(e => e.getBBox());
    if (bs.length < g.muscles.length / 2) return svg.remove();
    const x0 = Math.min(...bs.map(b => b.x)) - 18, y0 = Math.min(...bs.map(b => b.y)) - 18;
    const x1 = Math.max(...bs.map(b => b.x + b.width)) + 18, y1 = Math.max(...bs.map(b => b.y + b.height)) + 18;
    svg.setAttribute("viewBox", [x0, y0, x1 - x0, y1 - y0].map(Math.round).join(" "));
  });
}
export const KEY = `<ul class="key" aria-label="Séries nesta semana">${[["m0", "0"], ["l1", "até 2"], ["l2", "3 a 5"], ["l3", "6 a 9"], ["l4", "10 ou mais"]].map(([c, t]) => `<li style="--c:var(--${c})">${t}</li>`).join("")}</ul>`;
export const names = m => !Object.keys(m).length ? "Cardio" : Object.entries(m).filter(x => x[1] === 1).map(([k]) => MUSCLE[k]).map(x => /^Cabeça/.test(x.pt) ? x.g.name : x.name).filter((x, i, a) => a.indexOf(x) === i).join(", ");
export const STAR = `<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200-5.600-3.100L6.400 20l1.200-6.200L3 9.500l6.300-.8z"/></svg>`;
export const goalText = (n, goal) => !goal ? t("sem objetivo") : n >= goal ? t("objetivo feito") : t(goal - n <= 1 ? "falta {0}" : "faltam {0}", num(goal - n));
export function groupBars(list, before) {
  const v = groupSets(list), o = before && groupSets(before), m = load(list), top = Math.max(20, ...Object.values(v), ...Object.values(goals()));
  return `<ul class="gbars">${GROUPS.map(g => [g, v[g.id] || 0]).sort((a, b) => isPrio(b[0].id) - isPrio(a[0].id) || b[1] - a[1]).map(([g, n]) => {
    const goal = goals()[g.id], note = [isPrio(g.id) ? t("prioridade") : "", goalText(n, goal), o ? t("{0} na semana anterior", num(o[g.id] || 0)) : ""].filter(Boolean).join(" · ");
    const head = `<span>${isPrio(g.id) ? STAR : ""}${g.name}</span><b>${goal ? t("{0} de {1}", num(n), goal) : num(n)}</b><i style="--w:${n / top * 100}%;--t:${goal / top * 100}%"${goal ? "" : ' class="nogoal"'}></i><small>${note}</small>`;
    return g.muscles.length === 1 ? `<li><div class="gb">${head}</div></li>` : `<li><details data-g="${g.id}"${OPEN.has(g.id) ? " open" : ""}><summary class="gb">${head}</summary><ul class="plain">${g.muscles.map(x => `<li><div class="line"><span>${x.name}</span><span class="end">${sets(m[x.id] || 0)}</span></div></li>`).join("")}</ul></details></li>`;
  }).join("")}</ul>`;
}
export const OPEN = new Set();
export const sign = n => `${n > 0 ? "+" : n < 0 ? "−" : ""}${num(Math.abs(Math.round(n * 10) / 10))}`;
const pickList = (label, id, l, on) => `<label class="field">${label}<select data-pf="${id}">${l.map(([k, t]) => `<option value="${k}"${(on || "") === k ? " selected" : ""}>${t}</option>`).join("")}</select></label>`;
export const eqField = p => pickList("Equipamento", "eq", [["", "Tudo"], ...Object.entries(EQUIP)], p.eq);
export const groupField = p => pickList("Músculo", "g", [["", "Todos"], ...GROUPS.map(g => [g.id, g.name]), ["cardio", "Cardio"]], p.g);
