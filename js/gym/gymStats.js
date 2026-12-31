// gymStats.js
// Ginásio, Progresso: séries por músculo, força, treinos feitos e medidas do corpo.

import { state } from "../state.js";
import { exercise } from "./gymData.js";
import { groupSets, liftLog, records, vol, work, kind, num, amount, setText, isDb, isBar, COLS, newest, weekday } from "./gymModel.js";
import { $, ico, esc, GROUPS, nameOf, sets, cap1, done, goals, at, short, sign, groupBars } from "./gymParts.js";
import { addDays, parseLocalDate, todayLocal } from "../utils.js";
import { locale, t } from "../i18n.js";

export const P = { sec: "musculos", effort: "sets", wk: 0, mg: "peito", lift: null, body: "peso" };
export const BODY_KINDS = { peso: "Peso", peito: "Peito", ombros: "Ombros", braco: "Braço", antebraco: "Antebraço", cintura: "Cintura", abdomen: "Abdómen", anca: "Anca", coxa: "Coxa", gemeo: "Gémeo" };
export const bodyUnit = k => (k === "peso" ? "kg" : "cm");
export const bodyLog = k => (k === "peso" ? state.weightHistory.map(w => ({ date: w.date, value: w.weight })) : state.gym.measures.filter(m => m.kind === k))
  .toSorted((a, b) => a.date.localeCompare(b.date));

export const tabs = on => `<div class="gtabs" role="group" aria-label="Ginásio">${[["home", "Treinar"], ["stats", "Progresso"]].map(([k, t]) => `<button type="button" data-a="tab" data-id="${k}" aria-pressed="${k === on}">${t}</button>`).join("")}</div>`;
export const when3 = d => cap1(at(d).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }));
export const histRow = d => `<li><button class="line" type="button" data-a="hist" data-id="${d.id}"><span>${esc(d.name)}<small>${when3(d)}</small></span><span class="end">${sets(d.list.filter(e => kind(e.id) !== "cardio").reduce((s, e) => s + e.n, 0))}</span></button></li>`;
const EFFORT = { sets: ["Séries", e => kind(e.id) === "cardio" ? 0 : e.n, ""], days: ["Treinos", null, ""], kg: ["Kg levantados", e => vol(e), " kg"], cardio: ["Cardio", e => kind(e.id) === "cardio" ? work(e).reduce((s, x) => s + x.reps, 0) : 0, " min"] };
function effort(k) { return Array.from({ length: 10 }, (_, i) => 9 - i).map(ago => { const d = done().filter(x => x.ago === ago); return { ago, v: k === "days" ? d.length : Math.round(d.flatMap(x => x.list).reduce((s, x) => s + EFFORT[k][1](x), 0)) }; }); }
const wkName = ago => { const today = todayLocal(); return short(parseLocalDate(addDays(today, -weekday(today) - 7 * ago))); };
export const recRow = r => `<li><div class="line"><span>${nameOf(r.id)}<small>${short(r.date)}</small></span><span class="end">${setText(r.best, r.id)}</span></div></li>`;
export function stats() {
  const chip = (a, on, l) => `<div class="chips" role="group">${l.map(([k, t]) => `<button type="button" data-a="${a}" data-id="${k}" aria-pressed="${k === on}">${t}</button>`).join("")}</div>`;
  $("#gymMain").innerHTML = `${tabs("stats")}<section class="gv home stats-view">${chip("sec", P.sec, [["musculos", "Músculos"], ["forca", "Força"], ["treinos", "Treinos"], ["corpo", "Corpo"]]).replace('class="chips"', 'class="chips secs"')}<div class="col">
    <article class="card pcard" data-sec="musculos"><div class="today-head"><h2>Séries por músculo</h2><button class="text-button" type="button" data-a="goals">Objetivos</button></div><div class="wk"><button class="icon-button x" type="button" data-a="wk" data-d="1" aria-label="Semana anterior">${ico("chevron-left")}</button><b id="gymWkT"></b><button class="icon-button x" type="button" data-a="wk" data-d="-1" aria-label="Semana seguinte">${ico("chevron-right")}</button></div><p class="muted">O traço é o teu objetivo da semana. Quando o músculo só ajuda, a série conta metade. Toca num grupo para veres cada músculo.</p><div id="gymGb"></div></article>
    <article class="card pcard" data-sec="forca"><h2>Levantamentos</h2><p class="muted" id="gymNoLift">Aparece aqui quando guardares o primeiro treino.</p><div class="pcard" id="gymLiftBox"><label class="field">Exercício<select id="gymLift">${records(done()).map(r => `<option value="${r.id}"${r.id === P.lift ? " selected" : ""}>${nameOf(r.id)}</option>`).join("")}</select></label><div class="big"><strong id="gymLfV"></strong><p class="muted" id="gymLfD"></p></div><div class="money-chart-box" style="height:190px"><canvas id="gymLfC" role="img"></canvas></div><p class="muted" id="gymLfN"></p><details class="money-chart-table"><summary>Ver como tabela</summary><table><thead><tr><th scope="col">Dia</th><th scope="col">Melhor série</th><th scope="col" id="gymLfH"></th></tr></thead><tbody id="gymLfT"></tbody></table></details></div></article>
    <article class="card pcard" data-sec="treinos"><h2>Treinos feitos</h2><p class="muted">Os dias estão na Agenda, com o resto da tua semana.</p><ul class="plain" id="gymHl"></ul><button class="text-button" type="button" data-a="hists">Ver todos os treinos</button></article>
    <article class="card pcard" data-sec="corpo"><div class="today-head"><h2>Corpo</h2><button class="text-button" type="button" data-a="measure">Juntar medida</button></div><div>${chip("bodyk", P.body, Object.entries(BODY_KINDS))}</div><div class="big"><strong id="gymBdV"></strong><p class="muted" id="gymBdD"></p></div><div class="money-chart-box" id="gymBdBox" style="height:170px"><canvas id="gymBdC" role="img"></canvas></div><details class="money-chart-table"><summary>Ver como tabela</summary><table><thead><tr><th scope="col">Dia</th><th scope="col">Valor</th></tr></thead><tbody id="gymBdT"></tbody></table></details><p class="muted">O peso é o que já registas no Prumo. As outras medidas são novas.</p></article></div>
    <div class="col"><article class="card pcard" data-sec="musculos"><h2>Um músculo ao longo das semanas</h2><label class="field">Grupo<select id="gymMgS">${GROUPS.map(g => `<option value="${g.id}"${g.id === P.mg ? " selected" : ""}>${g.name}</option>`).join("")}</select></label><p class="muted" id="gymMgD"></p><div class="money-chart-box" style="height:180px"><canvas id="gymMgC" role="img"></canvas></div><details class="money-chart-table"><summary>Ver como tabela</summary><table><thead><tr><th scope="col">Semana de</th><th scope="col">Séries</th></tr></thead><tbody id="gymMgT"></tbody></table></details></article>
    <article class="card pcard" data-sec="forca" id="gymRecBox"><h2>Recordes</h2><p class="muted">O peso mais alto que já fizeste em cada exercício.</p><ul class="plain" id="gymRec"></ul><button class="text-button" type="button" data-a="recs" id="gymRecAll">Ver todos os recordes</button></article>
    <article class="card pcard" data-sec="treinos"><h2>Esforço</h2><p class="muted" id="gymEfCap"></p><div id="gymEfChips">${chip("effort", P.effort, Object.entries(EFFORT).map(([k, x]) => [k, x[0]]))}</div><div class="money-chart-box" style="height:200px"><canvas id="gymEfC" role="img"></canvas></div><details class="money-chart-table"><summary>Ver como tabela</summary><table><thead><tr><th scope="col">Semana de</th><th scope="col">Séries</th><th scope="col">Kg</th><th scope="col">Treinos</th><th scope="col">Cardio</th></tr></thead><tbody id="gymEfT"></tbody></table></details></article>
    </div></section>`;
  charts();
}
const CH = {};
function draw(id, type, labels, data, unit, tips, goal) {
  const css = getComputedStyle(document.documentElement), c = n => css.getPropertyValue(n).trim(), min = Math.min(...data), max = Math.max(...data), pad = Math.max((max - min) * .25, max * .01);
  CH[id]?.destroy();
  const cv = $("#" + id); cv.setAttribute("aria-label", t("De {0} ({1}) a {2} ({3})", num(data[0]) + unit, labels[0], num(data.at(-1)) + unit, labels.at(-1)));
  if (window.Chart) CH[id] = new window.Chart(cv, { type, data: { labels, datasets: [{ data, backgroundColor: c("--viz-1"), borderColor: c("--viz-1"), borderWidth: type === "line" ? 2 : 0, borderRadius: 4, borderSkipped: "bottom", maxBarThickness: 24, tension: 0, pointRadius: data.length > 1 ? 4 : 6, pointHoverRadius: 6, pointBorderColor: c("--surface"), pointBorderWidth: 2 }, ...(goal ? [{ type: "line", data: data.map(() => goal), borderColor: c("--text"), borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0 }] : [])] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, font: { family: getComputedStyle(document.body).fontFamily }, interaction: { mode: "index", intersect: false }, plugins: { legend: { display: false }, tooltip: { backgroundColor: c("--surface"), titleColor: c("--text"), bodyColor: c("--text"), borderColor: c("--viz-axis"), borderWidth: 1, padding: 10, displayColors: false, filter: x => !x.datasetIndex, callbacks: { label: x => tips ? tips[x.dataIndex] : `${num(x.raw)}${unit}` } } },
      scales: { x: { offset: true, grid: { display: false }, border: { color: c("--viz-axis") }, ticks: { color: c("--muted"), maxRotation: 0, autoSkipPadding: 14 } }, y: { ...(type === "bar" ? { beginAtZero: true } : { suggestedMin: min - pad, suggestedMax: max + pad }), border: { display: false }, grid: { color: c("--viz-grid") }, ticks: { color: c("--muted"), maxTicksLimit: 5, precision: type === "bar" ? 0 : undefined, callback: v => `${num(v)}${unit}` } } } } });
}
export function charts() {
  if (!$(".stats-view")) return;
  const press = (box, k) => document.querySelectorAll(`[data-a="${box}"]`).forEach(b => b.setAttribute("aria-pressed", b.dataset.id === k));
  press("sec", P.sec); document.querySelectorAll("#gymMain [data-sec]").forEach(c => c.classList.toggle("off", c.dataset.sec !== P.sec)); press("effort", P.effort); press("bodyk", P.body);
  const e = effort(P.effort), all = { sets: effort("sets"), kg: effort("kg"), days: effort("days"), cardio: effort("cardio") }, u = EFFORT[P.effort][2];
  $("#gymEfCap").textContent = `${t({ sets: "Séries feitas em cada semana. A última ainda está a meio.", kg: "Peso vezes repetições, tudo somado, em cada semana. A última ainda está a meio.", days: "Treinos feitos em cada semana. A última ainda está a meio.", cardio: "Minutos de cardio em cada semana. A última ainda está a meio." }[P.effort])}${P.effort === "kg" ? ` ${t("Compara só semanas parecidas: as pernas pesam sempre mais, e o peso do teu corpo não conta. Cada halter conta uma vez.")}` : ""}`;
  draw("gymEfC", "bar", e.map(x => wkName(x.ago)), e.map(x => x.v), u);
  $("#gymEfT").innerHTML = e.map((x, i) => `<tr><td>${wkName(x.ago)}</td><td>${num(all.sets[i].v)}</td><td>${num(all.kg[i].v)}</td><td>${all.days[i].v}</td><td>${all.cardio[i].v} min</td></tr>`).reverse().join("");
  $("#gymWkT").textContent = P.wk ? `Semana de ${wkName(P.wk)}` : "Esta semana";
  $('[data-a=wk][data-d="1"]').disabled = P.wk >= 9; $('[data-a=wk][data-d="-1"]').disabled = P.wk <= 0;
  $("#gymGb").innerHTML = groupBars(done().filter(d => d.ago === P.wk).flatMap(d => d.list), P.wk < 9 ? done().filter(d => d.ago === P.wk + 1).flatMap(d => d.list) : null);
  const mg = effort("days").map(x => ({ ago: x.ago, v: groupSets(done().filter(d => d.ago === x.ago).flatMap(d => d.list))[P.mg] || 0 })), full = mg.slice(-5, -1), avg = full.reduce((s, x) => s + x.v, 0) / 4;
  $("#gymMgD").textContent = `${t("Média de {0} séries nas últimas 4 semanas completas.", num(avg))}${goals()[P.mg] ? ` ${t("O tracejado é o teu objetivo, {0}.", goals()[P.mg])}` : ""}`;
  draw("gymMgC", "bar", mg.map(x => wkName(x.ago)), mg.map(x => x.v), "", null, goals()[P.mg]);
  $("#gymMgT").innerHTML = mg.map(x => `<tr><td>${wkName(x.ago)}</td><td>${num(x.v)}</td></tr>`).reverse().join("");
  $("#gymHl").innerHTML = [...done()].sort(newest).slice(0, 5).map(histRow).join("") || `<li class="muted">Ainda não há treinos feitos.</li>`;
  if (!done().some(d => d.list.some(e => e.id === P.lift))) P.lift = records(done())[0]?.id;
  $("#gymLiftBox").hidden = $("#gymRecBox").hidden = !P.lift; $("#gymNoLift").hidden = !!P.lift;
  bodyChart();
  if (!P.lift) return;
  $("#gymLift").innerHTML = records(done()).map(r => `<option value="${r.id}"${r.id === P.lift ? " selected" : ""}>${nameOf(r.id)}</option>`).join("");
  const l = liftLog(P.lift, done()), load = l.at(-1).load, a = l[0], z = l.at(-1), kgBody = state.weightHistory.at(-1)?.weight;
  $("#gymLfV").textContent = load ? `${num(z.v)} kg` : amount(z.v, P.lift);
  $("#gymLfD").textContent = `${t(load ? "Força estimada." : "Melhor série.")} ${l.length < 2 ? t("É o primeiro registo.") : t("{0} desde {1}.", sign(z.v - a.v) + (load ? " kg" : ""), short(a.date))}`;
  $("#gymLfN").textContent = load ? [t("É o peso que farias uma só vez, calculado pela tua melhor série."), z.best.reps > 10 && t("Com mais de 10 repetições é menos certa."), kgBody && isBar(P.lift) && t("Hoje é {0} vezes o teu peso.", num(z.v / kgBody)), isDb(P.lift) && t("É o peso de cada halter.")].filter(Boolean).join(" ") : t("Conta a série com mais {0}.", t(COLS[kind(P.lift)]).toLowerCase());
  $("#gymLfH").textContent = load ? "Força estimada" : COLS[kind(P.lift)];
  draw("gymLfC", "line", l.map(x => short(x.date)), l.map(x => x.v), load ? " kg" : "", l.map(x => load ? t("{0} kg, com {1}", num(x.v), setText(x.best, P.lift)) : setText(x.best, P.lift)));
  $("#gymLfT").innerHTML = l.map(x => `<tr><td>${short(x.date)}</td><td>${setText(x.best, P.lift)}</td><td>${num(x.v)}${load ? " kg" : ""}</td></tr>`).reverse().join("");
  const recs = records(done());
  $("#gymRec").innerHTML = recs.slice(0, 6).map(recRow).join("");
  $("#gymRecAll").hidden = recs.length <= 6;
}

function bodyChart() {
  const l = bodyLog(P.body), u = bodyUnit(P.body), z = l.at(-1);
  $("#gymBdBox").hidden = !z; $("#gymBdBox + details").hidden = !z;
  $("#gymBdV").textContent = z ? `${num(z.value)} ${u}` : "";
  $("#gymBdD").textContent = !z ? "Ainda sem medidas. Junta a primeira." : l.length < 2 ? short(at(z)) : `${sign(z.value - l[0].value)} ${u} desde ${short(at(l[0]))}.`;
  if (!z) return;
  draw("gymBdC", "line", l.map(x => short(at(x))), l.map(x => x.value), ` ${u}`);
  $("#gymBdT").innerHTML = l.map(x => `<tr><td>${short(at(x))}</td><td>${num(x.value)} ${u}</td></tr>`).reverse().join("");
}
