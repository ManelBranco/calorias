// gymUI.js
// Separador Ginásio: início, treino a decorrer e as folhas (exercícios, plano, histórico).
// O HTML é montado em texto: tudo o que a pessoa escreve passa por esc(). As contas estão em gymModel.js.

import { state, onChange, addWeightEntry } from "../state.js";
import { showToast, todayLocal, toLocalDateString } from "../utils.js";
import { t, t as tr, lang } from "../i18n.js";
import { fetchExerciseSteps } from "../supabase/dataService.js";
import { EX, exercise, baseId } from "./gymData.js";
import { CLIPS } from "./gymBody.js";
import {
  advise, groupSets, load, recordOf, beaten, looksWrong, records, habits, doneFirst, vol, work, kind, num, plural, minutes, amount, setText, shortSet, kgn, kgCol, COLS,
  stepOf, floorOf, sided, canSplit, flip, isDb, isBar, loaded, newest, weekday,
} from "./gymModel.js";
import { saveWorkout, removeWorkout, saveLog, removeLog, saveMeasure, setPrefs, keepSession } from "./gymState.js";
import {
  $, esc, ico, GROUPS, EQUIP, MUSCLE, DAYS, LONG, nameOf, sets, cap1, done, workouts, goals, notes, isPrio,
  at, short, level, body, bodies, crop, KEY, names, STAR, groupBars, OPEN, eqField, groupField,
} from "./gymParts.js";
import { P, BODY_KINDS, bodyUnit, bodyLog, tabs, when3, histRow, recRow, stats, charts } from "./gymStats.js";

let session = null;   // treino a decorrer (também em state.gym.session, para não se perder)
let ask = null;       // série acabada de marcar: "Quantas ainda fazias?"
let stack = [], draft = null, restEnd = 0, restLen = 1, lock = null;

const week = () => load(done().filter(d => !d.ago).flatMap(d => d.list));
const active = () => $("#gymView").classList.contains("active");
const openView = () => { if (!active()) $(".bottom-nav [data-view='gymView']").click(); };
function refresh() {
  if (!active() || training()) return;
  if ($(".stats-view")) stats(); else home();
}
// Com uma folha aberta, o aviso aparece dentro dela: por baixo não se via.
function say(message, undo) {
  if ($("#gymSheet").open) $("#gymSay").textContent = t(message);
  else showToast(message, undo ? { actionLabel: "Anular", onAction: undo } : {});
}
function editLog(change, repaint = true) {
  const id = stack.at(-1).id, l = structuredClone(state.gym.logs.find(x => x.id === id));
  change(l);
  if (!l.list.some(e => work(e).length)) return A.hdel({ id });
  saveLog(l);
  if (repaint) paint(true);
}

const when = w => w.days.length ? w.days.map(d => DAYS[d]).join(", ") : "Livre";
const focus = w => { const v = groupSets(w.ex); return Object.keys(v).sort((a, b) => v[b] - v[a]).slice(0, 3).map(k => GROUPS.find(g => g.id === k).name.toLowerCase()).join(", "); };
function prioBox() {
  if (!state.gym.prefs.prio.length) return `<button class="text-button" data-a="goals" type="button">Escolher músculos prioritários</button>`;
  const v = groupSets(workouts().flatMap(w => w.days.flatMap(() => w.ex)));
  return `<div class="prio"><div class="today-head"><h4>Músculos prioritários</h4><button class="text-button" data-a="goals" type="button">Mudar</button></div><ul class="plain">${GROUPS.filter(g => isPrio(g.id)).map(g => {
    const n = v[g.id] || 0, miss = goals()[g.id] - n;
    return `<li><button class="line" data-a="muscle" data-id="${g.muscles[0].id}" type="button">${STAR}<span style="flex:1">${g.name}<small>${miss > 0 ? `O plano tem ${num(n)} de ${goals()[g.id]} séries. Junta mais ${num(miss)}.` : `O plano chega: ${num(n)} de ${goals()[g.id]} séries.`}</small></span></button></li>`;
  }).join("")}</ul></div>`;
}
function home() {
  setTraining(false);
  const TODAY = weekday(todayLocal());
  const v = week(), gv = groupSets(done().filter(d => !d.ago).flatMap(d => d.list)), today = workouts().filter(w => w.days.includes(TODAY)), isDone = w => done().some(d => d.date === todayLocal() && d.workoutId === w.id), next = today.find(w => !isDone(w));
  $("#gymMain").innerHTML = `${tabs("home")}<section class="gv home"><div class="col">
    <article class="card bodycard"><div><h2>O teu corpo esta semana</h2><p class="muted">Quanto mais forte a cor, mais trabalhaste. Toca num músculo para veres os exercícios.</p></div>${bodies(v, { tap: 1, cap: 1 })}${KEY}<details class="group mlist" data-g="lista"${OPEN.has("lista") ? " open" : ""}><summary><span>Séries por músculo</span>${ico("chevron-down")}</summary><ul class="plain">${GROUPS.map(g => {
      const max = gv[g.id] || 0;
      return g.muscles.length === 1 ? `<li><button class="line" data-a="muscle" data-id="${g.muscles[0].id}" type="button"><i class="dot l${level(max)}"></i><span style="flex:1">${g.name}</span><span class="end">${sets(max)}</span></button></li>`
        : `<li><details data-g="m-${g.id}"${OPEN.has("m-" + g.id) ? " open" : ""}><summary><i class="dot l${level(max)}"></i><span>${g.name}</span><span class="end">${sets(max)}</span>${ico("chevron-down")}</summary><ul class="plain">${g.muscles.map(m => `<li><button class="line" data-a="muscle" data-id="${m.id}" type="button"><i class="dot l${level(v[m.id])}"></i><span style="flex:1;font-weight:500">${m.name}</span><span class="end">${sets(v[m.id] || 0)}</span></button></li>`).join("")}</ul></details></li>`;
    }).join("")}</ul></details></article></div>
    <div class="col${session || !workouts().length ? " first" : ""}">${session ? `<article class="card work"><div><p class="muted">Treino a meio</p><h3>${esc(session.name)}</h3><p class="muted">${doneSets().reduce((s, e) => s + e.n, 0)} de ${sets(session.ex.flatMap(work).length)} feitas</p></div><div class="acts"><button class="primary-button" data-a="resume" type="button">Continuar</button><button class="secondary-button" data-a="drop" type="button">Deitar fora</button></div></article>` : ""}<article class="card work"${session ? " hidden" : ""}><div><p class="muted">Hoje, ${LONG[TODAY]}</p>${today.length ? today.map(w => `<div class="tw"><div><h3>${esc(w.name)}</h3><p class="muted">${isDone(w) ? "Feito. Bom treino!" : t("{0}, cerca de {1} min", plural(w.ex.length, "exercício", "exercícios"), minutes(w.ex))}</p></div>${isDone(w) || today.length < 2 ? "" : `<button class="${w === next ? "primary" : "secondary"}-button" data-a="start" data-id="${w.id}" type="button" aria-label="Começar ${esc(w.name)}">Começar</button>`}</div>`).join("") : `<h3>${workouts().length ? "Sem treino marcado" : "Cria o teu primeiro treino"}</h3>${workouts().length ? "" : `<p class="muted">Escolhes os exercícios e os dias. Os treinos marcados aparecem na Agenda.</p>`}`}</div>
      <div class="acts">${next && today.length < 2 ? `<button class="primary-button" data-a="start" data-id="${next.id}" type="button">Começar</button>` : ""}${workouts().length ? `<button class="secondary-button" data-a="pickw" type="button">Outro treino</button>` : `<button class="primary-button" data-a="new" type="button">Criar treino</button><button class="secondary-button" data-a="free" type="button">Treino livre</button>`}</div></article>
    <article class="card"${workouts().length ? "" : " hidden"}><div class="today-head"><h3>O teu plano</h3><button class="text-button" data-a="new" type="button">Criar treino</button></div><ul class="plain">${workouts().map(w => `<li><button class="line" data-a="edit" data-id="${w.id}" type="button"><span>${esc(w.name)}<small>${cap1(focus(w))}</small></span><span class="end">${when(w)}</span></button></li>`).join("")}</ul>${prioBox()}<button class="secondary-button wide" data-a="plan" type="button">Ver séries por músculo do plano</button><button class="text-button wide" data-a="learn" type="button">Porquê estes números?</button></article></div></section>`;
}

const mkLive = e => { const a = advise(e, done(), todayLocal()); return { ...e, sets: a.sets, tip: a }; };

const doneSets = () => session.ex.map(e => ({ id: e.id, n: work(e).filter(s => s.ok).length }));
const allDone = e => e.sets.every(s => s.ok);
function start(w) {
  openView(); // primeiro o separador: ao abrir, lê o treino guardado
  session = { name: w.name, workoutId: w.id ?? null, t0: Date.now(), at: Date.now(), cur: 0, ex: w.ex.map(mkLive) };
  ask = null;
  live(); window.scrollTo(0, 0);
}
function setTraining(on) {
  document.body.classList.toggle("training", on);
  if (on) awake(); else { lock?.release().catch(() => {}); lock = null; }
  tickRest();
}
// O ecrã fica ligado durante o treino. Perde-se ao mudar de app, por isso pede-se outra vez ao voltar.
async function awake() {
  if (lock && !lock.released) return;
  try { lock = await navigator.wakeLock?.request("screen") ?? null; } catch { lock = null; }
}
const keep = () => keepSession(session);
const training = () => document.body.classList.contains("training");
const mins = () => Math.max(0, Math.round((Math.min(Date.now(), session.at + 15 * 60000) - session.t0) / 60000));
function live() {
  setTraining(true); keep();
  const S = session;
  $("#gymMain").innerHTML = `<section class="gv live"><div class="top"><button class="icon-button x" data-a="leave" type="button" aria-label="Sair do treino">${ico("chevron-left")}</button><div><h2>${esc(S.name)}</h2><p class="muted" id="gymProg"></p></div><button class="add" data-a="finish" type="button">Acabar</button></div>
    <article class="card now" id="gymNow"></article><div class="col">${S.ex.map((e, i) => card(e, i)).join("")}<button class="secondary-button" data-a="addlive" type="button">Juntar exercício</button></div></section>`;
  now();
}
// Uma linha com o recorde do exercício; muda logo que é batido.
const CUP = `<svg class="cup" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v6a4 4 0 0 1-8 0V4ZM8 6H4.500a3.500 3.500 0 0 0 3.800 4M16 6h3.500a3.500 3.500 0 0 1-3.800 4M12 14v4M8.500 20h7M10 20l.5-2h3l.5 2"/></svg>`;
function prLine(e) {
  const old = recordOf(e.id, done()), b = beaten(e, done());
  if (!old) return "";
  const was = setText(old.s, e.id);
  if (!b) return `<p class="pr">${CUP}<span>${tr("Recorde: {0}", was)}</span><small>${short(at(old))}</small></p>`;
  return `<p class="pr new">${CUP}<b>${tr(b.type === "forca" ? "Recorde de força: {0}" : "Recorde novo: {0}", setText(b.s, e.id))}</b><small>${tr(b.type === "forca" ? "Peso: {0}" : "Antes: {0}", was)}</small></p>`;
}
// A coluna "Antes" dá lugar à marca PR na série que bateu o recorde.
function wasCell(e, s, w) {
  const was = !s.warm && e.tip.last[w - 1];
  return beaten(e, done())?.s === s ? `<span class="was"><em>PR</em></span>` : `<span class="was">${was ? shortSet(was, e.id) : "–"}</span>`;
}
function marks(i) {
  const e = session.ex[i], root = $(`#gymMain [data-x="${i}"]`);
  if (!root?.querySelector(".sets")) return;
  let w = 0;
  if (root.querySelector(".pr")) root.querySelector(".pr").outerHTML = prLine(e);
  root.querySelectorAll(".set:not(.h)").forEach((x, j) => { const s = e.sets[j]; if (!s.warm) w++; x.querySelector(".was").outerHTML = wasCell(e, s, w); });
}
function card(e, i) {
  const S = session, X = exercise(e.id), n = work(e).filter(s => s.ok).length, t = work(e).length, tied = e.ss || S.ex[i - 1]?.ss, tag = tied ? `<span class="tag">Supersérie</span>` : "";
  if (i !== S.cur) return `<article class="card ex shutx${allDone(e) ? " full" : ""}${tied ? " tied" : ""}" data-x="${i}"><button type="button" class="line" data-a="cur" data-i="${i}" aria-expanded="false"><span>${nameOf(X.id)}<small>${beaten(e, done()) ? `<span class="tag">PR</span>` : ""}${tag}${n ? tr("{0} de {1}", n, sets(t)) : `${sets(t)}. ${tr(e.tip.title)}`}</small></span>${allDone(e) ? ico("check") : ico("chevron-down")}</button></article>`;
  let w = 0;
  return `<article class="card ex${tied ? " tied" : ""}" data-x="${i}"><button class="how" type="button" data-a="how" data-id="${e.id}" aria-label="Ver como se faz: ${nameOf(X.id)}">${thumb(X)}<span><h3>${nameOf(X.id)}</h3><small>${tag}${names(X.m)}. Descanso de ${clock(e.rest)}</small></span></button>
    <div class="tip ${e.tip.dir}"><b>${e.tip.title}</b><span>${e.tip.why}</span></div>${notes()[e.id] ? `<p class="note"><b>Nota:</b> ${esc(notes()[e.id])}</p>` : ""}${prLine(e)}${sided(e.id) ? `<p class="muted side">Faz os dois lados e marca a série uma vez. O peso e as repetições são de cada lado.</p>` : ""}
    <div class="sets"><div class="set h" aria-hidden="true"><span></span><span>Antes</span><span>${kgCol(e.id)}</span><span>${COLS[kind(e.id)]}</span><span>Feita</span></div>${e.sets.map((s, j) => { const k = s.warm ? "A" : ++w, l = `${nameOf(X.id)}, ${s.warm ? tr("aquecimento") : tr("série {0}", k)}`; return `<div class="set${s.ok ? " ok" : ""}${s.warm ? " warm" : ""}"><b>${k}</b>${wasCell(e, s, w)}<input data-f="kg" data-i="${i}" data-j="${j}" inputmode="decimal" value="${kgn(s.kg)}" aria-label="${l}, ${tr(kgCol(e.id))}"><input data-f="reps" data-i="${i}" data-j="${j}" inputmode="numeric" value="${s.reps || ""}" aria-label="${l}, ${tr(COLS[kind(e.id)]).toLowerCase()}"><button class="tick" type="button" data-a="tick" data-i="${i}" data-j="${j}" aria-pressed="${s.ok}" aria-label="${tr("{0} feita", l)}">${ico("check")}</button></div>`; }).join("")}</div>
    <div class="exfoot"><button class="text-button" data-a="addset" data-i="${i}" type="button">Juntar série</button><button class="text-button" data-a="opts" data-i="${i}" type="button">Mais opções</button></div></article>`;
}
function now() {
  const d = doneSets(), n = d.reduce((s, e) => s + e.n, 0), t = session.ex.reduce((s, e) => s + work(e).length, 0);
  $("#gymProg").textContent = `${n} de ${sets(t)}, ${mins()} min`;
  $("#gymNow").innerHTML = bodies(load(d));
}
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
function rest(s) { restLen = s; restEnd = Date.now() + s * 1000; tickRest(); }
function tickRest() {
  const left = Math.ceil((restEnd - Date.now()) / 1000), on = left > 0 && training();
  if (left <= 0 && restEnd) { restEnd = 0; if (session) { ask = null; say("Descanso acabou. Próxima série!"); navigator.vibrate?.(200); } }
  const asking = training() && ask && Date.now() < ask.until;
  $("#gymRest").hidden = !on && !asking; $("#gymRrow").hidden = !on || !!asking; $("#gymAsk").hidden = !asking; $("#gymAskN").textContent = on ? clock(left) : ""; $("#gymMain").classList.toggle("resting", on || !!asking);
  $("#gymRest i").style.transform = `scaleX(${on ? Math.min(1, (restEnd - Date.now()) / 1000 / restLen) : 0})`;
  if (on) $("#gymRestT").textContent = clock(left);
  if (session && training() && $("#gymProg")) { const p = $("#gymProg"), x = p.textContent.replace(/\d+ min$/, `${mins()} min`); if (x !== p.textContent) p.textContent = x; }
}
const stopRest = () => { restEnd = 0; ask = null; tickRest(); };

function chain(i) { const x = session.ex; let a = i, b = i; while (a && x[a - 1].ss) a--; while (x[b].ss && b < x.length - 1) b++; return [a, b]; }
function goTo(i) {
  const moved = session.cur !== i; session.cur = i; live();
  if (moved) $(`[data-x="${i}"]`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function unlink(l, i) { l[i].ss = false; if (l[i - 1]) l[i - 1].ss = false; }
function shift(l, i, d) { const k = i + d; if (k < 0 || k >= l.length) return i; unlink(l, i); unlink(l, k); [l[i], l[k]] = [l[k], l[i]]; return k; }
const row = (a, t, x = "") => `<li><button class="line" type="button" data-a="${a}" ${x}><span>${t}</span></button></li>`;
const src2 = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;

/* Folhas: uma só janela, com páginas empilhadas */
function openSheet(page) { stack.push(page); if (!$("#gymSheet").open) $("#gymSheet").showModal(); paint(); $("#gymSheetB").scrollTop = 0; }
function back() { stack.pop(); stack.length ? paint() : shut(); }
function setGoals(patch, more = {}) { setPrefs({ goals: { ...goals(), ...patch }, ...more }); paint(true); }
function shut() { stack = []; if ($("#gymSheet").open) $("#gymSheet").close(); }
function paint(keep) {
  const p = stack.at(-1), y = $("#gymSheetB").scrollTop, r = PAGES[p.t](p);
  $("#gymSheetT").textContent = r.title; $("#gymSheetB").innerHTML = r.html; $("#gymSheet [data-a=back]").hidden = stack.length < 2;
  if (r.group) crop($("#gymSheetB .zoom"), r.group);
  $("#gymSay").textContent = "";
  if (keep) $("#gymSheetB").scrollTop = y;
}
const src = e => e.media && `https://raw.githubusercontent.com/laurentwu/open-exercises-dataset/02e4fd1a676455a4a7624d8d2d96cb8e2fd59e70/media/${e.media}.webp`;
// Instruções: vêm da base de dados quando se abre o exercício e ficam nesta visita.
const STEPS = new Map();
function stepsHtml(e) {
  const x = e.steps ? { steps: e.steps, lang: "en" } : STEPS.get(e.id);
  if (!x) return `<p class="muted">A abrir as instruções…</p>`;
  if (x === "off") return `<p class="muted">As instruções precisam de conta e de internet.</p>`;
  return x.steps.length ? `<h3>Como se faz</h3><ol class="steps-en" lang="${x.lang}" translate="no">${x.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : `<p class="muted">Ainda sem instruções.</p>`;
}
async function loadSteps(id) {
  const e = exercise(id);
  if (e.steps || (STEPS.has(id) && STEPS.get(id) !== "off")) return;
  STEPS.set(id, await fetchExerciseSteps(baseId(id), lang).catch(() => null) ?? "off");
  const p = stack.at(-1);
  if (p?.t === "how" && p.id === id) $("#gymSteps").innerHTML = stepsHtml(e);
}
const thumb = e => e.media ? `<svg class="icon play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/></svg>` : "";
const exRow = (e, p, h = {}) => {
  const on = p.pick === "draft" && draft.ex.some(x => baseId(x.id) === e.id) || p.pick === "live" && session.ex.some(x => baseId(x.id) === e.id);
  return `<li><div class="line"><button class="how" type="button" data-a="how" data-id="${e.id}" aria-label="Ver como se faz: ${nameOf(e.id)}">${thumb(e)}<span>${nameOf(e.id)}<small>${h[e.id] ? `<span class="tag">${tr("Fizeste a {0}", short(at(h[e.id])))}</span>` : ""}${EQUIP[e.eq]}. ${names(e.m)}</small></span></button>${p.pick ? `<button class="add" type="button" data-a="pick" data-id="${e.id}" aria-pressed="${on}" aria-label="${on ? "Já está no treino" : "Juntar"}: ${nameOf(e.id)}">${on ? "Está" : p.pick === "swap" ? "Trocar" : "Juntar"}</button>` : `<button class="add" type="button" data-a="use" data-id="${e.id}" aria-label="Pôr num treino: ${nameOf(e.id)}">Pôr num treino</button>`}</div></li>`;
};
const flat = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Quem procura em português também encontra os nomes que ainda estão em inglês.
const PT = { unilateral: "one arm|single arm|one leg|single leg|unilateral", supino: "bench press", remada: "row", agachamento: "squat", puxada: "pulldown", elevacoes: "pull-up|raise", elevacao: "raise", flexoes: "push-up", aberturas: "fly", "peso morto": "deadlift", gemeos: "calf", abdominais: "crunch|sit-up", encolhimento: "shrug", prensa: "leg press", rosca: "curl", cardio: "treadmill|bike|elliptical|rowing|stair", halteres: "dumbbell", halter: "dumbbell", barra: "barbell", cabo: "cable", maquina: "lever|smith|sled", martelo: "hammer", banco: "bench", inclinado: "incline", declinado: "decline", lateral: "lateral", laterais: "lateral", ombro: "shoulder", ombros: "shoulder", perna: "leg", pernas: "leg", afundos: "lunge", prancha: "plank", extensao: "extension", triceps: "tricep", biceps: "bicep|curl", kettlebell: "kettlebell", punho: "wrist" };
const find = (e, q) => { const n = flat(`${nameOf(e.id)} ${e.alias}`); return q.replace("peso morto", "deadlift").split(/\s+/).filter(w => w && !/^(de|do|da|no|na|com|em|a|o)$/.test(w)).every(w => n.includes(w) || PT[w]?.split("|").some(x => n.includes(x))); };
const more = (l, p, k, row = e => exRow(e, p)) => { const n = p[k] || (k === "nr" ? 30 : 6); return l.slice(0, n).map(row).join("") + (l.length > n ? `<li><button class="text-button wide" type="button" data-a="more1" data-id="${k}" data-d="${n + 30}">Ver mais (${l.length - n})</button></li>` : ""); };
function results(p) {
  const q = flat(p.q || "").trim();
  const h = habits(done()), cur = p.pick === "swap" ? session.ex[p.i] && baseId(session.ex[p.i].id) : null; // trocar por ele próprio não serve
  const l = doneFirst(Object.values(EX).filter(e => e.id !== cur && (!p.eq || e.eq === p.eq) && (!p.g || p.g === "cardio" && kind(e.id) === "cardio" || Object.keys(e.m).some(m => e.m[m] === 1 && MUSCLE[m].g.id === p.g)) && (!q || find(e, q))).sort((a, b) => !a.pt - !b.pt), h);
  return l.length ? `<li class="muted">${plural(l.length, "exercício", "exercícios")}</li>` + more(l, p, "nr", e => exRow(e, p, h)) : `<li class="muted" style="padding:14px 0">Nenhum exercício com esta procura.</li>`;
}
const PAGES = {
  how(p) {
    const e = exercise(p.id), v = load([{ id: e.id, n: 10 }]), help = Object.entries(e.m).filter(x => x[1] < 1).map(([k]) => MUSCLE[k]).map(x => /^Cabeça/.test(x.pt) ? x.g.name : x.name).filter((x, i, a) => a.indexOf(x) === i).join(", ");
    return { title: nameOf(e.id), html: `${e.media ? `<figure class="demo"><img src="${src(e)}" width="512" height="384" alt="Animação: ${esc(nameOf(e.id))}"></figure>` : `<div class="zoom small">${body("front", v, { label: "Músculos, frente" })}${body("back", v, { label: "Músculos, costas" })}</div><p class="muted">Este exercício ainda não tem animação. O desenho mostra os músculos que trabalha.</p>`}
      <p><b>Trabalha mais:</b> ${names(e.m)}.${help ? `<br><b>Também ajuda:</b> ${help}.` : ""}<br><b>Equipamento:</b> ${EQUIP[e.eq].toLowerCase()}.</p>
      ${recordOf(e.id, done()) ? `<p class="pr">${CUP}<span>${tr("O teu recorde: {0}", setText(recordOf(e.id, done()).s, e.id))}</span><small>${short(at(recordOf(e.id, done())))}</small></p>` : ""}
      <div id="gymSteps">${stepsHtml(e)}</div>
      ${training() || p.nouse ? "" : `<button class="primary-button" type="button" data-a="use" data-id="${e.id}">Pôr num treino</button>`}
      ${e.media ? `<p class="muted">Animação: <a href="https://github.com/laurentwu/open-exercises-dataset" target="_blank" rel="noopener">Open Exercises Dataset</a>, de Laurent Wu, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>.</p>` : ""}` };
  },
  muscle(p) {
    const m = MUSCLE[p.id], v = week(), h = habits(done()), all = doneFirst(Object.values(EX).filter(e => e.m[p.id] && (!p.eq || e.eq === p.eq)), h), row = e => exRow(e, p, h);
    const main = all.filter(e => e.m[p.id] === 1), help = all.filter(e => e.m[p.id] < 1);
    const last = done().filter(d => !d.ago && d.list.some(e => exercise(e.id).m[p.id])).sort(newest)[0];
    return { title: m.g.name, group: m.g, html: `<div class="zoom">${["front", "back"].map(s => body(s, v, { tap: 1, only: m.g.id, sel: p.id, label: `${m.name}, ${s === "front" ? "frente" : "costas"}` })).join("")}</div>
      ${m.g.muscles.length > 1 ? `<div class="chips" role="group" aria-label="Músculo">${m.g.muscles.map(x => `<button type="button" data-a="mus" data-id="${x.id}" aria-pressed="${x.id === p.id}">${x.name}</button>`).join("")}</div>` : ""}
      <p>${v[p.id] ? `<b>${sets(v[p.id])}</b> esta semana. Último treino: ${last.date === todayLocal() ? t("hoje") : LONG[last.day]}. Quando só ajuda, cada série conta metade.` : "Ainda não o trabalhaste esta semana."}</p>${eqField(p)}
      <div><h3>Trabalham mais</h3><ul class="plain">${more(main, p, "n1", row) || `<li class="muted" style="padding:14px 0">Nenhum com este equipamento.</li>`}</ul></div>
      ${help.length ? `<div><h3>Também ajudam</h3><ul class="plain">${more(help, p, "n2", row)}</ul></div>` : ""}` };
  },
  use(p) { return { title: "Pôr em que treino?", html: `<p>${nameOf(p.id)}</p>${workouts().length ? "" : `<p class="muted">Ainda não tens treinos.</p><button class="primary-button" type="button" data-a="new">Criar treino</button>`}<ul class="plain">${workouts().map(w => { const on = w.ex.some(e => baseId(e.id) === baseId(p.id)); return `<li><div class="line"><span>${esc(w.name)}<small>${when(w)}</small></span><button class="add" type="button" data-a="into" data-id="${w.id}" aria-pressed="${on}">${on ? "Está" : "Juntar"}</button></div></li>`; }).join("")}</ul>` }; },
  lib(p) { return { title: p.pick === "swap" ? "Trocar exercício" : "Juntar exercício", html: `<label class="field">Procurar em ${num(Object.keys(EX).length)} exercícios<input id="gymQ" type="search" value="${esc(p.q || "")}" autocomplete="off"></label><div class="picks">${groupField(p)}${eqField(p)}</div><ul class="plain" id="gymRes">${results(p)}</ul>` }; },
  edit(p) {
    const l = load(draft.ex);
    return { title: draft.id ? "Mudar treino" : "Criar treino", html: `<label class="field">Nome<input id="gymWname" value="${esc(draft.name)}" placeholder="Por exemplo, Push" maxlength="40" autocomplete="off"></label>
      <fieldset class="field"><legend>Dias na Agenda</legend><div class="chips days">${DAYS.map((d, i) => `<button type="button" data-a="day" data-id="${i}" aria-pressed="${draft.days.includes(i)}">${d}</button>`).join("")}</div></fieldset><p class="muted">${draft.days.length ? "Repete-se todas as semanas nestes dias." : "Sem dias, fica livre: fazes quando quiseres."}</p>
      ${draft.days.length ? `<label class="field">A que horas (opcional)<input id="gymWtime" type="time" value="${draft.time || ""}"></label>` : ""}
      <div>${draft.ex.length ? `<h3>Exercícios</h3><ul class="plain">${draft.ex.map((e, i) => {
        const X = exercise(e.id), k = kind(e.id), st = (t, a, v, d, w) => `<span class="step"><i>${t}</i><button type="button" data-a="${a}" data-id="${i}" data-d="-${d}" aria-label="${nameOf(X.id)}: menos ${w}">−</button><b>${v}</b><button type="button" data-a="${a}" data-id="${i}" data-d="${d}" aria-label="${nameOf(X.id)}: mais ${w}">+</button></span>`;
        const tag = e.ss || draft.ex[i - 1]?.ss ? `<span class="tag">Supersérie</span>` : "";
        return `<li class="edit"><button class="line" type="button" data-a="dopen" data-id="${i}" aria-expanded="${p.o === i}"><span>${nameOf(X.id)}<small>${tag}${sets(e.n)} de ${amount(e.reps, e.id)}, descanso de ${clock(e.rest)}</small></span>${ico("chevron-down")}</button>${p.o !== i ? "" : `<div class="steps">${st("Séries", "n", e.n, 1, "uma série")}${st(COLS[k], "p", e.reps, k === "time" ? 5 : 1, COLS[k].toLowerCase())}${st("Descanso", "r", clock(e.rest), 15, "15 segundos")}</div><div class="chips"><button type="button" data-a="how" data-id="${e.id}">Como se faz</button>${canSplit(e.id) ? `<button type="button" data-a="dside" data-id="${i}" aria-pressed="${sided(e.id)}">Um lado de cada vez</button>` : ""}${i ? `<button type="button" data-a="dshift" data-id="${i}" data-d="-1">Subir</button>` : ""}${i < draft.ex.length - 1 ? `<button type="button" data-a="dshift" data-id="${i}" data-d="1">Descer</button><button type="button" data-a="dss" data-id="${i}" aria-pressed="${!!e.ss}">Supersérie com o seguinte</button>` : ""}<button type="button" data-a="rm" data-id="${i}">Tirar</button></div>`}</li>`; }).join("")}</ul>` : `<p class="muted">Ainda sem exercícios.</p>`}</div>
      <button class="secondary-button" type="button" data-a="addex">Juntar exercício</button>
      ${draft.ex.length ? `<div><h3>O que este treino trabalha</h3><div style="max-width:250px;margin:10px auto 0">${bodies(l)}</div></div>` : ""}
      <div class="acts"><button class="primary-button" type="button" data-a="save">Guardar</button>${draft.id ? `<button class="secondary-button" type="button" data-a="go">Fazer agora</button>` : ""}</div>${draft.id ? `<button class="text-button danger" type="button" data-a="wdel" data-id="${draft.id}">Apagar este treino</button>` : ""}` };
  },
  finish() {
    const d = doneSets(), n = d.reduce((s, e) => s + e.n, 0), ns = d.reduce((s, e) => s + (kind(e.id) === "cardio" ? 0 : e.n), 0), kg = session.ex.reduce((s, e) => s + vol({ id: e.id, sets: e.sets.filter(x => x.ok) }), 0), left = session.ex.flatMap(work).filter(s => !s.ok).length;
    const rec = session.ex.map(e => [e.id, beaten(e, done())]).filter(x => x[1]);
    return { title: n ? "Treino feito" : "Ainda sem séries", html: n ? `<div class="stats"><div><strong>${ns}</strong><span class="muted">${ns === 1 ? "série" : "séries"}</span></div><div><strong>${mins()}</strong><span class="muted">min</span></div><div><strong>${num(kg)}</strong><span class="muted">kg no total</span></div></div>${rec.length ? `<div><h3>${rec.length === 1 ? "Recorde novo" : "Recordes novos"}</h3><ul class="plain">${rec.map(([id, b]) => `<li><div class="line"><span>${nameOf(id)}<small>${b.type === "forca" ? tr("Força estimada mais alta de sempre") : tr("Antes: {0}", setText(b.old.s, id))}</small></span><span class="end">${setText(b.s, id)}</span></div></li>`).join("")}</ul></div>` : ""}<div style="max-width:300px;margin:auto">${bodies(load(d))}</div>${left ? `<p>${t(left === 1 ? "Ficou {0} por fazer. Só contam as que marcaste." : "Ficaram {0} por fazer. Só contam as que marcaste.", sets(left))}</p>` : ""}<div class="acts"><button class="primary-button" type="button" data-a="store">Guardar treino</button><button class="secondary-button" type="button" data-a="close">Continuar</button></div>` : `<p>Marca pelo menos uma série para guardares o treino.</p><button class="primary-button" type="button" data-a="close">Voltar ao treino</button>` };
  },
  measure() { const name = BODY_KINDS[P.body], u = bodyUnit(P.body), last = bodyLog(P.body).at(-1); return { title: "Juntar medida", html: `<form id="gymMform" class="col" novalidate><label class="field">${t(name)} (${u})<input id="gymMval" inputmode="decimal" autocomplete="off" placeholder="${last ? num(last.value) : ""}" aria-describedby="gymMerr"></label><p id="gymMerr" role="alert" style="color:var(--danger)"></p><button class="primary-button" type="submit">Guardar</button></form>` }; },
  goals() { return { title: "Objetivos e prioridades", html: `<p>Quantas séries queres fazer por semana em cada grupo. Começa em 10. Com 0, o grupo fica sem objetivo.</p><p>Toca na estrela para dares prioridade a um grupo. O objetivo sobe 4 séries e ele aparece primeiro.</p><ul class="plain">${GROUPS.map(g => `<li><div class="line goal"><button class="starb" type="button" data-a="prio" data-id="${g.id}" aria-pressed="${isPrio(g.id)}" aria-label="Prioridade: ${g.name}">${STAR}</button><span>${g.name}</span><span class="step"><button type="button" data-a="goal" data-id="${g.id}" data-d="-1" aria-label="${g.name}: menos uma">−</button><b>${goals()[g.id]}</b><button type="button" data-a="goal" data-id="${g.id}" data-d="1" aria-label="${g.name}: mais uma">+</button></span></div></li>`).join("")}</ul>` }; },
  plan() {
    const l = workouts().flatMap(w => w.days.flatMap(() => w.ex)), free = workouts().filter(w => !w.days.length).length;
    return { title: "O teu plano", html: `<p>Séries por músculo numa semana inteira, se fizeres tudo o que está marcado. O traço é o teu objetivo.</p>${groupBars(l)}${free ? `<p class="muted">Os treinos livres não contam aqui.</p>` : ""}` };
  },
  leave() { return { title: "Já tens um treino a meio", html: `<p><b>${esc(session.name)}</b>, ${plural(doneSets().reduce((s, e) => s + e.n, 0), "série feita", "séries feitas")}. ${t("Se o deitares fora, essas séries não ficam guardadas.")}</p><div class="acts"><button class="primary-button" type="button" data-a="resume">Continuar treino</button><button class="secondary-button" type="button" data-a="quit">Deitar fora</button></div>` }; },
  opts(p) {
    const e = session.ex[p.i], i = p.i, x = `data-i="${i}"`, n = session.ex.length;
    return { title: nameOf(e.id), html: `<ul class="plain">${kind(e.id) === "kg" && work(e)[0].kg > floorOf(e.id) && !e.sets.some(s => s.warm) ? row("warm", "Juntar aquecimento", x) : ""}${canSplit(e.id) ? row("side", sided(e.id) ? "Fazer com os dois lados ao mesmo tempo" : "Fazer um lado de cada vez", x) : ""}${row("rmset", "Tirar série", x)}${row("swap", "Trocar por outro exercício", x)}${row("note", notes()[e.id] ? "Mudar nota" : "Escrever nota", `data-id="${e.id}"`)}${i ? row("shift", "Fazer mais cedo", `${x} data-d="-1"`) : ""}${i < n - 1 ? row("shift", "Fazer mais tarde", `${x} data-d="1"`) + row("ss", e.ss ? "Desfazer supersérie" : `Supersérie com ${nameOf(session.ex[i + 1].id)}`, x) : ""}${row("rmex", "Tirar do treino de hoje", x)}</ul><p class="muted">As mudanças são só para hoje. O teu plano fica igual.</p>` };
  },
  note(p) { return { title: "Nota", html: `<form id="gymNform" class="col"><label class="field">${nameOf(p.id)}<textarea id="gymNval" rows="3" maxlength="200" placeholder="Por exemplo, banco na posição 4">${esc(notes()[p.id] || "")}</textarea></label><p class="muted">Aparece sempre que fizeres este exercício.</p><button class="primary-button" type="submit">Guardar</button></form>` }; },
  pickw() { return { title: "Que treino queres fazer?", html: `<ul class="plain">${workouts().map(w => `<li><button class="line" type="button" data-a="start" data-id="${w.id}"><span>${esc(w.name)}<small>${cap1(focus(w))}</small></span><span class="end">${plural(w.ex.length, "exercício", "exercícios")}</span></button></li>`).join("")}${`<li><button class="line" type="button" data-a="free"><span>Treino livre<small>Escolhes os exercícios na hora</small></span></button></li>`}</ul>` }; },
  hist(p) {
    const d = done().find(x => x.id === p.id);
    return { title: d.name, html: `<p>${when3(d)}${d.min ? `, ${d.min} min` : ""}. ${t("Toca num número para o corrigires.")}</p>${d.list.map((e, i) => { let w = 0; return `<div class="hx"><h3>${nameOf(e.id)}</h3><div class="sets"><div class="set h" aria-hidden="true"><span></span><span>${kgCol(e.id)}</span><span>${COLS[kind(e.id)]}</span><span></span></div>${e.sets.map((s, j) => { const k = s.warm ? "A" : ++w, l = `${nameOf(e.id)}, ${s.warm ? tr("aquecimento") : tr("série {0}", k)}`; return `<div class="set${s.warm ? " warm" : ""}"><b>${k}</b><input data-h="kg" data-i="${i}" data-j="${j}" inputmode="decimal" value="${kgn(s.kg)}" aria-label="${l}, ${tr(kgCol(e.id))}"><input data-h="reps" data-i="${i}" data-j="${j}" inputmode="numeric" value="${s.reps}" aria-label="${l}, ${tr(COLS[kind(e.id)]).toLowerCase()}"><button class="icon-button x" type="button" data-a="hrm" data-i="${i}" data-j="${j}" aria-label="Apagar: ${l}">${ico("x")}</button></div>`; }).join("")}</div></div>`; }).join("")}<button class="text-button danger" type="button" data-a="hdel" data-id="${d.id}">Apagar este treino</button>` };
  },
  hists() { return { title: "Todos os treinos", html: `<ul class="plain">${[...done()].sort(newest).map(histRow).join("")}</ul>` }; },
  recs() { return { title: "Recordes", html: `<ul class="plain">${records(done()).map(recRow).join("")}</ul>` }; },
  // Um treino marcado, aberto a partir da Agenda.
  planned(p) {
    const w = workouts().find(x => x.id === p.id);
    return { title: w.name, html: `<p>${when3(p)}${w.time ? `, ${w.time}` : ""}. ${t("{0}, cerca de {1} min", plural(w.ex.length, "exercício", "exercícios"), minutes(w.ex))}.</p><ul class="plain">${w.ex.map(e => `<li><div class="line"><span>${nameOf(e.id)}</span><span class="end">${e.n} × ${kind(e.id) === "kg" ? e.reps : amount(e.reps, e.id)}</span></div></li>`).join("")}</ul><div class="acts"><button class="primary-button" type="button" data-a="start" data-id="${w.id}">${p.date === todayLocal() ? "Começar" : "Fazer agora"}</button><button class="secondary-button" type="button" data-a="edit" data-id="${w.id}">Mudar treino</button></div>` };
  },
  learn() { return { title: "Porquê estes números?", html: `
    <div><h3>Quando subo o peso?</h3><p>Em 2009, o ACSM recomendou subir 2 a 10% quando já fazes 1 ou 2 repetições acima do alvo. ${src2("https://pubmed.ncbi.nlm.nih.gov/19204579/", "ACSM, 2009")}</p><p>A regra desta app é um pouco mais simples: sobes quando chegas ao alvo em todas as séries sem ir ao limite. O passo é de 2 kg em cada halter, 2,5 kg na barra, nas máquinas e nos cabos, e 5 kg nos exercícios grandes de pernas. Se isso for mais de 10%, peço primeiro mais 2 repetições.</p></div>
    <div><h3>Quantas séries por semana?</h3><p>Cerca de 10 por grupo para ganhar músculo, e cada grupo pelo menos duas vezes por semana. ${src2("https://acsm.org/resistance-training-guidelines-update-2026/", "Resumo do ACSM, 2026")}</p><p>Mais séries podem dar mais músculo, mas cada uma rende menos. Contar metade quando o músculo só ajuda foi a conta que melhor funcionou em 67 estudos. ${src2("https://sportrxiv.org/index.php/server/preprint/view/460", "Pelland e colegas")}</p></div>
    <div><h3>Tenho de ir até ao limite?</h3><p>Os estudos não dizem todos o mesmo. Numa análise, acabar mais perto do limite deu mais músculo e quase não mudou a força. ${src2("https://pubmed.ncbi.nlm.nih.gov/38393985/", "Robinson e colegas, 2024")}</p><p>O ACSM diz que ir mesmo ao limite não deu sempre melhores resultados. ${src2("https://acsm.org/resistance-training-guidelines-update-2026/", "Resumo do ACSM, 2026")}</p><p>Como prática comum, deixa 1 a 3 repetições por fazer.</p></div>
    <div><h3>Quanto descanso?</h3><p>Para ganhar músculo, mais de 1 minuto parece ajudar um pouco. Acima de 1 minuto e meio não se viu diferença. ${src2("https://www.frontiersin.org/articles/10.3389/fspor.2024.1429789/full", "Singer e colegas, 2024")}</p><p>Nos exercícios pesados é comum descansar 2 a 3 minutos, para renderes mais na série seguinte.</p></div>
    <div><h3>O aquecimento conta?</h3><p>Não. São séries leves para preparares o movimento, por isso ficam fora dos totais.</p></div>
    <div><h3>E uma semana mais leve?</h3><p>Se um exercício não melhora há 3 semanas, sugiro baixar cerca de 10%, ou o passo mais pequeno que houver. Se vários pesos param de subir e andas cansado, faz uma semana com metade das séries. São práticas comuns no ginásio. Não encontrei um estudo que diga o número certo.</p></div>
    <div><h3>O que é um recorde (PR)?</h3><p>É o peso mais alto que já fizeste num exercício. Com o mesmo peso, ganha a série com mais repetições. O aquecimento não conta.</p><p>O recorde de força é outra coisa: levantaste menos peso, mas com tantas repetições que a força estimada é a maior de sempre. Só conta até 10 repetições.</p></div>
    <div><h3>O que é a força estimada?</h3><p>O peso que farias uma só vez, calculado pela tua melhor série. É menos certa quando a série tem mais de 10 repetições. Serve para veres a tendência, não para tentares esse peso.</p></div>
    <p class="muted">Se tiveres uma dor forte ou que não passa, pára e fala com um profissional de saúde.</p>
    <p class="muted">Desenho dos músculos: Humanome, a partir de Z-Anatomy e BodyParts3D, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>, alterado.</p>` }; },
};
const inPlan = id => workouts().flatMap(w => w.ex).find(e => baseId(e.id) === id);
const fresh = id => inPlan(id) ? { ...inPlan(id), ss: false } : kind(id) === "cardio" ? { id, n: 1, rest: 60, kg: 0, reps: 20 } : kind(id) === "time" ? { id, n: 3, rest: 60, kg: 0, reps: 30 } : ({ id, n: 3, rest: isBar(id) || stepOf(id) === 5 ? 150 : 90, kg: exercise(id).eq === "corpo" ? 0 : isDb(id) ? 6 : isBar(id) ? 20 : 10, reps: 10 });
const copy = w => ({ ...w, days: [...w.days], ex: w.ex.map(e => ({ ...e })) });
const A = {
  muscle: d => openSheet({ t: "muscle", id: d.id }), mus: d => { stack.at(-1).id = d.id; paint(true); },
  start: d => { if (session) return openSheet({ t: "leave" }); shut(); start(workouts().find(w => w.id === d.id)); }, free: () => { if (session) return openSheet({ t: "leave" }); shut(); start({ name: "Treino livre", ex: [] }); openSheet({ t: "lib", pick: "live" }); },
  new: () => { draft = { name: "", days: [], time: null, ex: [] }; openSheet({ t: "edit" }); }, edit: d => { draft = copy(workouts().find(w => w.id === d.id)); openSheet({ t: "edit" }); },
  addex: () => openSheet({ t: "lib", pick: "draft" }), addlive: () => openSheet({ t: "lib", pick: "live" }),
  swap: d => { const cur = session.ex[d.i], m = Object.entries(exercise(cur.id).m).find(x => x[1] === 1)?.[0]; openSheet({ t: "lib", pick: "swap", i: +d.i, g: m ? MUSCLE[m].g.id : "cardio" }); },
  how: d => { openSheet({ t: "how", id: d.id, nouse: stack.at(-1)?.pick }); loadSteps(d.id); },
  use: d => openSheet({ t: "use", id: d.id }),
  into: d => { const w = workouts().find(w => w.id === d.id), id = stack.at(-1).id; if (!w.ex.some(e => baseId(e.id) === baseId(id))) { saveWorkout({ ...w, ex: [...w.ex, fresh(baseId(id))] }); paint(true); say(t("Juntado a {0}", w.name)); } },
  pick: d => {
    const p = stack.at(-1);
    if (p.pick === "swap") { const o = session.ex[p.i], f = fresh(d.id); session.ex[p.i] = mkLive(kind(d.id) === kind(o.id) ? { ...f, n: work(o).length, rest: o.rest, ss: o.ss } : f); live(); return shut(); }
    const l = p.pick === "draft" ? draft.ex : session.ex, i = l.findIndex(e => baseId(e.id) === d.id);
    if (i < 0) l.push(p.pick === "draft" ? fresh(d.id) : mkLive(fresh(d.id)));
    else if (p.pick === "draft" || !l[i].sets.some(s => s.ok)) { if (!l[i].ss && l[i - 1]) l[i - 1].ss = false; l.splice(i, 1); } else return say("Já tem séries feitas.");
    if (p.pick === "live") live(); paint(true);
  },
  day: d => { const i = +d.id; draft.days = draft.days.includes(i) ? draft.days.filter(x => x !== i) : [...draft.days, i].sort(); paint(true); },
  n: d => { const e = draft.ex[d.id]; e.n = Math.min(10, Math.max(1, e.n + +d.d)); paint(true); }, r: d => { const e = draft.ex[d.id]; e.rest = Math.min(300, Math.max(15, e.rest + +d.d)); paint(true); },
  p: d => { const e = draft.ex[d.id]; e.reps = Math.min(kind(e.id) === "time" ? 600 : 100, Math.max(1, e.reps + +d.d)); paint(true); },
  more1: d => { stack.at(-1)[d.id] = +d.d; paint(true); }, plan: () => openSheet({ t: "plan" }),
  tab: d => { if (d.id === "stats") stats(); else home(); window.scrollTo(0, 0); },
  dopen: d => { const p = stack.at(-1); p.o = p.o === +d.id ? null : +d.id; paint(true); }, dshift: d => { stack.at(-1).o = shift(draft.ex, +d.id, +d.d); paint(true); }, dss: d => { draft.ex[d.id].ss = !draft.ex[d.id].ss; paint(true); },
  rm: d => { const l = draft.ex, i = +d.id; if (!l[i].ss && l[i - 1]) l[i - 1].ss = false; l.splice(i, 1); stack.at(-1).o = null; paint(true); },
  wdel: d => { const w = removeWorkout(d.id); shut(); refresh(); say("Treino apagado do plano. Os que já fizeste ficam.", () => saveWorkout(w)); },
  save: () => { if (!commit()) return; shut(); refresh(); say("Treino guardado."); }, go: () => { const w = commit(); if (w && session) return openSheet({ t: "leave" }); if (w) { shut(); start(w); } },
  more: () => { restEnd += 15000; restLen += 15; tickRest(); }, skip: stopRest, finish: () => openSheet({ t: "finish" }),
  effort: d => { P.effort = d.id; charts(); }, bodyk: d => { P.body = d.id; charts(); }, wk: d => { P.wk = Math.min(9, Math.max(0, P.wk + +d.d)); charts(); }, measure: () => openSheet({ t: "measure" }),
  goals: () => openSheet({ t: "goals" }), goal: d => setGoals({ [d.id]: goals()[d.id] + +d.d }),
  prio: d => { const on = !isPrio(d.id), { prio } = state.gym.prefs; setGoals({ [d.id]: goals()[d.id] + (on ? 4 : -4) }, { prio: on ? [...prio, d.id] : prio.filter(x => x !== d.id) }); },
  quit: () => { shut(); restEnd = 0; ask = null; session = null; keep(); home(); window.scrollTo(0, 0); },
  back, close: () => shut(),
  cur: d => goTo(+d.i), opts: d => openSheet({ t: "opts", i: +d.i }), learn: () => openSheet({ t: "learn" }), pickw: () => openSheet({ t: "pickw" }), note: d => openSheet({ t: "note", id: d.id }),
  tick: d => {
    const S = session, i = +d.i, j = +d.j, e = S.ex[i], s = e.sets[j];
    if (!s.ok) {
      const bad = !(s.reps > 0) ? `Escreve ${{ kg: "quantas repetições fizeste", time: "quantos segundos fizeste", cardio: "quantos minutos fizeste" }[kind(e.id)]}.` : s.reps > (kind(e.id) === "time" ? 3600 : 300) || s.kg > 600 ? "Esse número parece alto demais. Confirma." : "";
      if (bad) { say(bad); return $(`input[data-f="${s.kg > 600 ? "kg" : "reps"}"][data-i="${i}"][data-j="${j}"]`).focus(); }
    }
    if (!s.ok && !s.kg && loaded(e.id) && !s.zero) { s.zero = true; say("Escreve o peso. Se foi mesmo sem peso, toca outra vez."); return $(`input[data-f="kg"][data-i="${i}"][data-j="${j}"]`).focus({ preventScroll: true }); }
    if (!s.ok && s.sure !== s.kg && looksWrong(s, e.id, done())) { s.sure = s.kg; say(t("O teu recorde é {0}. Se {1} kg está certo, toca outra vez.", setText(recordOf(e.id, done()).s, e.id), kgn(s.kg))); return $(`input[data-f="kg"][data-i="${i}"][data-j="${j}"]`).focus({ preventScroll: true }); }
    const had = beaten(e, done()); s.ok = !s.ok; let to = i;
    if (!s.ok) stopRest(); else {
      const [a, b] = chain(i), open = k => !allDone(S.ex[k]), seq = (x, y) => { for (let k = x; k <= y; k++) if (open(k)) return k; return -1; };
      let pause = s.warm ? Math.min(60, e.rest) : e.rest;
      if (b > a && !s.warm) { const nx = seq(i + 1, b); if (nx >= 0) { to = nx; pause = 0; } else to = seq(a, b); }
      if (b === a && !open(i) || to < 0) { to = seq(i + 1, S.ex.length - 1); if (to < 0) to = seq(0, S.ex.length - 1); }
      if (to < 0) { to = i; pause = 0; }
      S.at = Date.now(); ask = s.warm || kind(e.id) !== "kg" ? null : { s, e, until: Date.now() + 15000 };
      if (pause) rest(pause); else { restEnd = 0; tickRest(); if (to !== i) say(t("Agora: {0}", nameOf(S.ex[to].id))); else if (S.ex.every(allDone)) say("Treino completo. Toca em Acabar."); }
    }
    goTo(to); ($(`.tick[data-i="${i}"][data-j="${j}"]`) || $(`[data-x="${to}"] .tick[aria-pressed="false"]`))?.focus({ preventScroll: true });
    const pr = s.ok && beaten(e, done()); // no fim, para nenhum outro aviso o tapar
    if (pr && pr.s === s && pr.s !== had?.s) { say(t(pr.type === "forca" ? "{0}: recorde de força, {1}!" : "{0}: recorde novo, {1}!", nameOf(e.id), setText(s, e.id))); navigator.vibrate?.([80, 60, 160]); }
  },
  rir: d => {
    const { s, e } = ask, r = +d.id, st = stepOf(e.id), more = work(e).some(x => !x.ok); s.rir = r; ask = null; keep(); tickRest();
    say(!more ? "Anotado." : r >= 4 && s.kg ? `Sobrou muito. Podes subir para ${kgn(s.kg + st)} kg.` : r === 0 && s.reps < e.reps - 1 && s.kg - st >= floorOf(e.id) ? `Ficou pesado. Podes descer para ${kgn(s.kg - st)} kg.` : "Anotado. Mantém o peso.");
  },
  addset: d => { const e = session.ex[d.i]; e.sets.push({ kg: e.sets.at(-1).kg, reps: e.sets.at(-1).reps, ok: false }); live(); },
  warm: d => { const e = session.ex[d.i], kg = work(e)[0].kg, st = stepOf(e.id), r = p => Math.max(floorOf(e.id), Math.round(kg * p / st) * st), l = [[r(.5), 8], [r(.75), 4]].filter(([k], i, a) => k < kg && (!i || k > a[0][0])); e.sets.unshift(...l.map(([kg, reps]) => ({ kg, reps, ok: false, warm: true }))); shut(); live(); },
  shift: d => { session.cur = shift(session.ex, +d.i, +d.d); shut(); live(); $(`[data-x="${session.cur}"]`).scrollIntoView({ block: "start" }); },
  ss: d => { const e = session.ex[d.i]; e.ss = !e.ss; shut(); live(); say(e.ss ? "Alternas os dois e descansas só no fim." : "Supersérie desfeita."); },
  // Com séries já feitas ficam os números: a pessoa só está a dizer como as fez.
  side: d => {
    const e = session.ex[d.i], f = flip(e, done()), keepSets = e.sets.some(s => s.ok);
    const { sets, tip, ...plan } = f, next = mkLive({ ...plan, n: work(e).length });
    session.ex[d.i] = keepSets ? { ...next, sets } : next;
    shut(); live(); say(sided(f.id) ? "Agora é um lado de cada vez." : "Agora são os dois lados.");
  },
  dside: d => { draft.ex[d.id] = flip(draft.ex[d.id], done()); paint(true); },
  rmex: d => { const S = session, i = +d.i, e = S.ex[i], link = [e.ss, S.ex[i - 1]?.ss], cur = S.cur; if (!e.ss && S.ex[i - 1]) S.ex[i - 1].ss = false; S.ex.splice(i, 1); S.cur = Math.max(0, Math.min(S.cur, S.ex.length - 1)); shut(); live(); say(t("{0}: saiu do treino.", nameOf(e.id)), () => { if (session === S) { S.ex.splice(i, 0, e); if (S.ex[i - 1]) S.ex[i - 1].ss = link[1]; S.cur = cur; live(); } }); },
  rmset: d => {
    const e = session.ex[d.i], S = session; if (e.sets.length === 1) return A.rmex(d);
    const j = e.sets.findLastIndex(s => !s.ok), at = j < 0 ? e.sets.length - 1 : j, [x] = e.sets.splice(at, 1);
    if (!work(e).length) { e.sets.splice(at, 0, x); return A.rmex(d); }
    shut(); live(); say("Série tirada.", () => { if (session === S) { e.sets.splice(at, 0, x); live(); } });
  },
  store: () => {
    const list = session.ex.map(e => ({ id: e.id, sets: e.sets.filter(s => s.ok).map(({ kg, reps, warm, rir }) => ({ kg, reps, ...(warm && { warm }), ...(rir != null && { rir }) })) })).filter(e => work(e).length).map(e => ({ ...e, n: work(e).length }));
    const t0 = new Date(session.t0);
    saveLog({ workoutId: session.workoutId, name: session.name, date: toLocalDateString(t0), time: t0.toTimeString().slice(0, 5), min: mins(), list });
    A.quit(); say("Treino guardado. Também está na Agenda.");
  },
  leave: () => { if (!doneSets().some(e => e.n)) return A.quit(); home(); window.scrollTo(0, 0); say("O treino fica à tua espera."); }, resume: () => { shut(); openView(); live(); goTo(session.cur); }, drop: () => openSheet({ t: "leave" }),
  hist: d => openSheet({ t: "hist", id: d.id }), hists: () => openSheet({ t: "hists" }), recs: () => openSheet({ t: "recs" }),
  hrm: d => editLog(l => { l.list[d.i].sets.splice(d.j, 1); }),
  hdel: d => {
    const l = removeLog(d.id);
    shut(); say("Treino apagado.", () => saveLog(l));
  },
  sec: d => { P.sec = d.id; charts(); },
};
function commit() {
  if (!draft.name.trim() || !draft.ex.length) { say(draft.ex.length ? "Dá um nome ao treino." : "Junta pelo menos um exercício."); return null; }
  draft.name = draft.name.trim();
  return (draft = copy(saveWorkout(draft)));
}

// Ao mudar de separador com o treino aberto, ele fica a meio.
export function leaveGym() { if (training()) home(); }
export function showGym() {
  session = state.gym.session;
  if (training()) return;
  home();
}
// Da Agenda e do Hoje: um treino feito ou um marcado.
export function openLogged(id) { if (state.gym.logs.some(l => l.id === id)) openSheet({ t: "hist", id }); }
export function openPlanned(id, date) { if (state.gym.workouts.some(w => w.id === id)) openSheet({ t: "planned", id, date }); }

let follow = [];
export function init() {
  session = state.gym.session;
  document.body.insertAdjacentHTML("beforeend", CLIPS);
  setInterval(tickRest, 250);
  let shown = state.gym, weights = state.weightHistory, theme = state.theme;
  onChange(() => {
    if (state.gym.session !== session) { session = state.gym.session; if (!session && training()) home(); } // saiu da conta
    const same = shown === state.gym && weights === state.weightHistory && theme === state.theme;
    shown = state.gym; weights = state.weightHistory; theme = state.theme;
    if (!same) refresh();
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && training()) awake(); });
  $("#gymSheet").addEventListener("close", () => { if (!$("#gymSheet").open) stack = []; }); // o aviso chega tarde: pode já haver outra folha
  document.addEventListener("click", e => {
    const a = e.target.closest(".gym [data-a]");
    if (a) return void A[a.dataset.a]?.({ ...a.dataset });
    const m = e.target.closest(".b[data-tap] [data-m]");
    if (m) return void ($("#gymSheet").open ? MUSCLE[m.dataset.m].g.id === MUSCLE[stack.at(-1).id].g.id && A.mus({ id: m.dataset.m }) : A.muscle({ id: m.dataset.m }));
    if (e.target === $("#gymSheet")) shut();
  });
  document.addEventListener("toggle", e => { const g = e.target.closest?.(".gym") && e.target.dataset.g; if (g) OPEN[e.target.open ? "add" : "delete"](g); }, true);
  document.addEventListener("error", e => { if (e.target.matches?.(".gym .demo img")) e.target.replaceWith(Object.assign(document.createElement("p"), { textContent: "A animação precisa de internet." })); }, true);
  document.addEventListener("focusin", e => { const t = e.target; if (!session || t.dataset?.f !== "kg" || !t.closest(".gym")) return; const l = session.ex[t.dataset.i].sets, s = l[t.dataset.j]; follow = l.map((x, k) => k).filter(k => k > t.dataset.j && !l[k].ok && !!l[k].warm === !!s.warm && l[k].kg === s.kg); });
  document.addEventListener("input", e => {
    if (e.target.id === "gymQ") { stack.at(-1).q = e.target.value; stack.at(-1).nr = 0; $("#gymRes").innerHTML = results(stack.at(-1)); }
    if (e.target.id === "gymWname") draft.name = e.target.value;
    if (e.target.id === "gymWtime") draft.time = e.target.value || null;
    if (!session || !e.target.closest(".gym") || !e.target.dataset.f) return;
    const t = e.target, { f, i, j } = t.dataset, v = parseFloat(t.value.replace(",", ".")), n = v >= 0 ? v : 0;
    { const l = session.ex[i].sets; l[j][f] = f === "reps" ? Math.round(n) : n; if (f === "kg") for (const k of follow) { l[k].kg = n; $(`input[data-f="kg"][data-i="${i}"][data-j="${k}"]`).value = kgn(n); } }
  });
  document.addEventListener("change", e => {
    const t = e.target;
    if (!t.closest?.(".gym")) return;
    if (t.dataset.f && session) { keep(); const s = session.ex[t.dataset.i].sets[t.dataset.j]; if (s.ok && !(s.reps > 0)) { s.ok = false; live(); say("Sem repetições, a série deixa de contar."); } else if (s.ok) { marks(+t.dataset.i); if (looksWrong(s, session.ex[t.dataset.i].id, done())) say("Esse peso é muito acima do teu recorde. Confirma."); } }
    if (t.dataset.h) {
      const { h, i, j } = t.dataset, v = parseFloat(t.value.replace(",", ".")), ok = h === "kg" ? v >= 0 && v <= 600 : v >= 1 && v <= 3600;
      if (ok) { editLog(l => { l.list[i].sets[j][h] = h === "reps" ? Math.round(v) : v; }, false); t.value = kgn(h === "reps" ? Math.round(v) : v); } else { paint(true); say("Esse número não dá. Ficou o que estava."); }
    }
    if (t.dataset.pf && stack.length) { const p = stack.at(-1); p[t.dataset.pf] = t.value; p.nr = p.n1 = p.n2 = 0; if (p.t === "lib") $("#gymRes").innerHTML = results(p); else { paint(true); $("#gymSheet [data-pf]")?.focus({ preventScroll: true }); } }
    if (t.id === "gymLift") { P.lift = t.value; charts(); }
    if (t.id === "gymMgS") { P.mg = t.value; charts(); }
  });
  document.addEventListener("submit", e => {
    if (e.target.id === "gymNform") {
      e.preventDefault();
      const { [stack.at(-1).id]: _, ...rest } = notes(), v = $("#gymNval").value.trim();
      setPrefs({ notes: v ? { ...rest, [stack.at(-1).id]: v } : rest });
      shut(); if (training()) live(); say("Nota guardada.");
    }
    if (e.target.id === "gymMform") {
      e.preventDefault();
      const v = parseFloat($("#gymMval").value.replace(",", "."));
      if (!(v >= (P.body === "peso" ? 20 : 5) && v <= 400)) { $("#gymMerr").textContent = "Escreve um número, por exemplo 84,5."; return; }
      if (P.body === "peso") addWeightEntry({ date: todayLocal(), weight: v }); else saveMeasure(P.body, v);
      shut(); say("Medida guardada.");
    }
  });
}
