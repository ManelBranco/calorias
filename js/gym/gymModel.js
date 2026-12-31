// gymModel.js
// Ginásio: validação, linhas do Supabase, contas de séries e a sugestão de peso.
// Puro (sem DOM nem estado), testável com node --test.
// Os limites são iguais aos da tabela: uma linha recusada pelo servidor perdia-se.

import { GROUPS, exercise, baseId, otherWay } from "./gymData.js";
import { locale, t } from "../i18n.js";
import { addDays, parseLocalDate } from "../utils.js";

export const GROUP_OF = Object.fromEntries(GROUPS.flatMap(g => g.muscles.map(m => [m.id, g.id])));
export const MEASURES = ["peito", "ombros", "braco", "antebraco", "cintura", "abdomen", "anca", "coxa", "gemeo"];
export const NAME_MAX = 40;
const MAX = { ex: 40, sets: 30, kg: 1000, reps: 3600, note: 200 };

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d/;
const asDate = v => (typeof v === "string" && DATE_RE.test(v.slice(0, 10)) ? v.slice(0, 10) : null);
const asTime = v => (typeof v === "string" && TIME_RE.test(v) ? v.slice(0, 5) : null);
const asStamp = v => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString(); };
const int = (v, min, max, or) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : or; };
const kilos = v => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) ? Math.min(MAX.kg, Math.max(0, n)) : 0; };
const list = v => (Array.isArray(v) ? v : []);
const known = e => e && typeof e === "object" && typeof e.id === "string" && /^[\w-]{1,60}$/.test(e.id);

const cleanName = v => String(v ?? "").trim().slice(0, NAME_MAX);
const planEx = e => ({ id: e.id, n: int(e.n, 1, 10, 3), rest: int(e.rest, 15, 300, 90), kg: kilos(e.kg), reps: int(e.reps, 1, 600, 10), ...(e.ss === true && { ss: true }) });
const doneSet = s => ({ kg: kilos(s?.kg), reps: int(s?.reps, 0, MAX.reps, 0), ...(s?.warm === true && { warm: true }), ...(s?.rir != null && { rir: int(s.rir, 0, 4, 0) }) });

// Um treino do plano. days: 0 = segunda. Sem dias fica livre.
export function normalizeWorkout(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const name = cleanName(raw.name);
  const ex = list(raw.ex).filter(known).slice(0, MAX.ex).map(planEx);
  if (!name || !ex.length) return null;
  const days = [...new Set(list(raw.days).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  return { id: String(raw.id), name, days, time: asTime(raw.time), ex, createdAt: asStamp(raw.createdAt) };
}

// Um treino feito. Só leva séries feitas; as de aquecimento ficam marcadas e não contam.
export function normalizeLog(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const date = asDate(raw.date);
  const done = list(raw.list).filter(known).slice(0, MAX.ex)
    .map(e => ({ id: e.id, sets: list(e.sets).map(doneSet).filter(s => s.reps > 0).slice(0, MAX.sets) }))
    .map(e => ({ ...e, n: work(e).length })).filter(e => e.n);
  if (!date || !done.length) return null;
  return {
    id: String(raw.id), workoutId: raw.workoutId ? String(raw.workoutId) : null, name: cleanName(raw.name) || "Treino livre",
    date, time: asTime(raw.time), min: int(raw.min, 0, 600, 0), list: done, createdAt: asStamp(raw.createdAt),
  };
}

export function normalizeMeasure(raw) {
  const date = asDate(raw?.date);
  const value = Math.round(Number(raw?.value) * 10) / 10;
  if (!raw?.id || !date || !MEASURES.includes(raw.kind) || !(value >= 5 && value <= 400)) return null;
  return { id: String(raw.id), kind: raw.kind, date, value };
}

// Objetivos por grupo (séries por semana), grupos com prioridade e notas dos exercícios.
export function normalizePrefs(raw) {
  const goals = Object.fromEntries(GROUPS.map(g => [g.id, int(raw?.goals?.[g.id] ?? 10, 0, 40, 10)]));
  const notes = Object.entries(raw?.notes && typeof raw.notes === "object" ? raw.notes : {})
    .filter(([id, v]) => id.length <= 60 && typeof v === "string" && v.trim()).map(([id, v]) => [id, v.trim().slice(0, MAX.note)]);
  return { goals, prio: [...new Set(list(raw?.prio))].filter(id => id in goals), notes: Object.fromEntries(notes) };
}

// O treino a meio fica só neste aparelho, para não se perder se a app fechar.
export function normalizeSession(raw) {
  const t0 = Number(raw?.t0);
  if (!raw || typeof raw !== "object" || !Number.isFinite(t0) || !Array.isArray(raw.ex)) return null;
  const ex = raw.ex.filter(e => known(e) && Array.isArray(e.sets) && e.sets.length && e.tip && Array.isArray(e.tip.last))
    .map(e => ({ ...planEx(e), tip: e.tip, sets: e.sets.map(s => ({ ...doneSet(s), ok: s?.ok === true })) }));
  return { name: cleanName(raw.name), workoutId: raw.workoutId ?? null, t0, at: Number(raw.at) || t0, cur: int(raw.cur, 0, Math.max(0, ex.length - 1), 0), ex };
}

export const workoutToRow = (w, userId) => ({ id: w.id, user_id: userId, name: w.name, days: w.days, start_time: w.time, exercises: w.ex, created_at: w.createdAt });
export const rowToWorkout = r => normalizeWorkout({ id: r.id, name: r.name, days: r.days, time: r.start_time, ex: r.exercises, createdAt: r.created_at });
export const logToRow = (l, userId) => ({ id: l.id, user_id: userId, workout_id: l.workoutId, name: l.name, log_date: l.date, start_time: l.time, minutes: l.min, exercises: l.list.map(({ id, sets }) => ({ id, sets })), created_at: l.createdAt });
export const rowToLog = r => normalizeLog({ id: r.id, workoutId: r.workout_id, name: r.name, date: r.log_date, time: r.start_time, min: r.minutes, list: r.exercises, createdAt: r.created_at });
export const measureToRow = (m, userId) => ({ id: m.id, user_id: userId, kind: m.kind, log_date: m.date, value: m.value });
export const rowToMeasure = r => normalizeMeasure({ id: r.id, kind: r.kind, date: r.log_date, value: r.value });
export const prefsToRow = (p, userId) => ({ user_id: userId, goals: p.goals, priorities: p.prio, notes: p.notes });
export const rowToPrefs = r => normalizePrefs({ goals: r.goals, prio: r.priorities, notes: r.notes });

// ---------- Datas ----------

export const weekday = date => (parseLocalDate(date).getDay() + 6) % 7;
const dayOf = d => parseLocalDate(d.date);
export const newest = (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
// Junta a cada treino há quantas semanas foi e o dia da semana.
export function withWeeks(logs, today) {
  const monday = parseLocalDate(addDays(today, -weekday(today)));
  return logs.map(l => { const day = weekday(l.date); return { ...l, day, ago: Math.round((monday - parseLocalDate(addDays(l.date, -day))) / 6048e5) }; });
}

// Treinos marcados de start até end (exclusive), só de hoje em diante e sem os que já estão feitos.
export function plannedWorkouts({ workouts, logs, today, start, end }) {
  const did = new Set(logs.map(l => `${l.workoutId}|${l.date}`)), out = [];
  for (let date = start > today ? start : today; date < end; date = addDays(date, 1)) {
    for (const w of workouts) if (w.days.includes(weekday(date)) && !did.has(`${w.id}|${date}`)) out.push({ id: w.id, name: w.name, date, time: w.time, min: minutes(w.ex) });
  }
  return out;
}

const LEGS = ["quadriceps", "isquios", "gluteos", "adutores"];
// Dias de ginásio que a Corrida usa para fugir às pernas: n nada, g ginásio, l pernas.
export function gymDaysFrom(workouts) {
  return Array.from({ length: 7 }, (_, d) => {
    const ex = workouts.filter(w => w.days.includes(d)).flatMap(w => w.ex);
    if (!ex.length) return "n";
    const v = groupSets(ex);
    return LEGS.reduce((s, k) => s + (v[k] || 0), 0) >= 6 ? "l" : "g";
  }).join("");
}

// Só mexe nos dias que o plano mudou: os que a pessoa marcou na Corrida ficam.
export function mergeGymDays(current, before, after) {
  return [...after].map((c, i) => (c === before[i] ? current[i] : c)).join("");
}

// ---------- Exercícios ----------

export const num = n => n.toLocaleString(locale, { maximumFractionDigits: 1 });
export const plural = (n, a, b) => `${num(n)} ${t(n === 1 ? a : b)}`;
export const kind = id => exercise(id).kind;
export const work = e => e.sets.filter(s => !s.warm);
// Feito um lado de cada vez: porque a pessoa escolheu ou porque o exercício já é assim.
const BORN_ONE = /\b(one|single)[ -](arm|leg|hand)|unilateral/i;
const bornOne = id => BORN_ONE.test(exercise(baseId(id)).en);
export const sided = id => id !== baseId(id) || bornOne(id);
export const canSplit = id => kind(id) !== "cardio" && !bornOne(id);
export const COLS = { kg: "Repetições", time: "Segundos", cardio: "Minutos" };
export const isDb = id => exercise(id).eq === "livre" && /halter|dumbbell/i.test(`${exercise(id).name} ${exercise(id).media || ""}`);
export const kgCol = id => kind(id) === "cardio" ? "km" : exercise(id).eq === "corpo" ? "kg a mais" : isDb(id) ? "kg cada" : "kg";
export const stepOf = id => isDb(id) ? 2 : id === baseId(id) && /^(prensa|agacha|morto|romeno|hip)$/.test(id) || id === baseId(id) && /leg press|squat|deadlift|hip thrust/i.test(exercise(id).name) ? 5 : 2.5;
// Uma barra olímpica vazia já pesa 20 kg; a EZ costuma pesar cerca de 10.
export const isEz = id => /\bez[ -]?bar/i.test(exercise(id).name);
export const isBar = id => exercise(id).eq === "livre" && !isEz(id) && !isDb(id) && (baseId(id) === "morto" || /\bbarra\b|barbell/i.test(exercise(id).name));
export const floorOf = id => isBar(id) ? 20 : isEz(id) ? 10 : stepOf(id);
export const loaded = id => kind(id) === "kg" && ["maq", "cabo", "livre"].includes(exercise(id).eq);
// Um exercício acabado de juntar: séries, descanso e um peso leve para a primeira vez.
export const startEx = id => kind(id) === "cardio" ? { id, n: 1, rest: 60, kg: 0, reps: 20 } : kind(id) === "time" ? { id, n: 3, rest: 60, kg: 0, reps: 30 }
  : { id, n: 3, rest: isBar(id) || stepOf(id) === 5 ? 150 : 90, kg: exercise(id).eq === "corpo" ? 0 : isDb(id) ? 6 : isBar(id) ? 20 : 10, reps: 10 };
export const kgn = n => n.toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false });
export const amount = (n, id) => ({ kg: plural(n, "repetição", "repetições"), time: `${n} s`, cardio: `${n} min` })[kind(id)];
export const setText = (s, id) => kind(id) === "cardio" ? `${s.reps} min${s.kg ? `, ${kgn(s.kg)} km` : ""}` : kind(id) === "time" ? `${s.reps} s${s.kg ? ` com ${kgn(s.kg)} kg` : ""}` : s.kg ? `${kgn(s.kg)} kg × ${s.reps}` : amount(s.reps, id);
export const shortSet = (s, id) => kind(id) === "cardio" ? `${s.reps} min` : kind(id) === "time" ? `${s.reps} s` : s.kg ? `${kgn(s.kg)} × ${s.reps}` : `× ${s.reps}`;
export const minutes = ex => Math.max(5, Math.round(ex.reduce((s, e) => s + e.n * ({ kg: 40, time: e.reps, cardio: e.reps * 60 }[kind(e.id)] * (sided(e.id) ? 2 : 1) + e.rest), 0) / 300) * 5);

// ---------- Séries ----------

export const load = list => { const v = {}; for (const { id, n } of list) for (const [m, w] of Object.entries(exercise(id).m)) v[m] = (v[m] || 0) + w * n; return v; };
// Uma série conta uma vez por grupo, com o maior peso que lá tiver (1 principal, 0,5 ajuda).
export function groupSets(list) {
  const v = {};
  for (const { id, n } of list) { const g = {}; for (const [m, w] of Object.entries(exercise(id).m)) g[GROUP_OF[m]] = Math.max(g[GROUP_OF[m]] || 0, w); for (const k in g) v[k] = (v[k] || 0) + g[k] * n; }
  return v;
}

// Um lado de cada vez são duas vezes o peso escrito. Nos halteres cada um já conta só uma vez.
export const vol = e => (kind(e.id) === "kg" ? work(e).reduce((s, x) => s + x.kg * x.reps, 0) * (sided(e.id) && !isDb(e.id) ? 2 : 1) : 0);
export const rm = s => (s.reps === 1 ? s.kg : s.kg * (1 + s.reps / 30));
export function liftLog(id, done) {
  return done.filter(d => d.list.some(e => e.id === id && work(e).length)).map(d => {
    const s = d.list.filter(e => e.id === id).flatMap(work), load = kind(id) === "kg" && s.some(x => x.kg > 0);
    const best = s.reduce((a, b) => (load ? rm(b) > rm(a) : b.reps > a.reps) ? b : a);
    return { date: dayOf(d), best, v: load ? Math.round(rm(best) * 10) / 10 : best.reps, load };
  }).sort((a, b) => a.date - b.date);
}
// Quando fizeste cada exercício pela última vez e em quantos treinos.
export function habits(done) {
  const h = {};
  for (const d of done) for (const id of new Set(d.list.filter(e => work(e).length).map(e => baseId(e.id)))) {
    const x = h[id] ??= { date: d.date, n: 0 };
    x.n++; if (d.date > x.date) x.date = d.date;
  }
  return h;
}
// Primeiro os que já fizeste, do mais recente para o mais antigo; no mesmo dia, o que fazes mais vezes.
export const doneFirst = (list, h) => [...list].sort((a, b) => !h[a.id] - !h[b.id] || (h[a.id] ? h[b.id].date.localeCompare(h[a.id].date) || h[b.id].n - h[a.id].n : 0));

// O recorde é o peso mais alto; com o mesmo peso, mais repetições. Sem peso, no tempo e no cardio, conta a série maior.
const heavier = (a, b, id) => (kind(id) === "kg" ? a.kg - b.kg || a.reps - b.reps : a.reps - b.reps || a.kg - b.kg);
const topSet = (list, id) => list.reduce((a, s) => (!a || heavier(s, a, id) > 0 ? s : a), null);
export function recordOf(id, done) {
  let top = null;
  for (const d of [...done].sort((a, b) => newest(b, a))) {
    const s = topSet(d.list.filter(e => e.id === id).flatMap(work), id);
    if (s && (!top || heavier(s, top.s, id) > 0)) top = { s, date: d.date };
  }
  return top;
}
// O que o treino de agora já bateu. "forca": menos peso, mas a força estimada é a maior de sempre
// (só até 10 repetições, porque acima disso a conta é pouco certa). Na primeira vez não há recorde para bater.
export function beaten(e, done) {
  const old = recordOf(e.id, done), ok = work(e).filter(s => s.ok && s.reps > 0), s = topSet(ok, e.id);
  if (!old || !s) return null;
  if (heavier(s, old.s, e.id) > 0) return { type: "peso", s, old };
  if (kind(e.id) !== "kg") return null;
  const max = Math.max(...done.flatMap(d => d.list.filter(x => x.id === e.id).flatMap(work)).map(rm));
  const f = ok.filter(x => x.kg > 0 && x.reps <= 10).reduce((a, x) => (!a || rm(x) > rm(a) ? x : a), null);
  return f && rm(f) > max + .05 ? { type: "forca", s: f, old } : null;
}
// Um peso muito acima do recorde costuma ser engano (625 em vez de 62,5).
export const looksWrong = (s, id, done) => { const r = recordOf(id, done)?.s.kg ?? 0; return kind(id) === "kg" && r > 0 && s.kg > r * 1.5 && s.kg - r >= 20; };

export function records(done) {
  return [...new Set(done.flatMap(d => d.list.map(e => e.id)))].map(id => ({ id, r: recordOf(id, done) })).filter(x => x.r)
    .map(({ id, r }) => ({ id, best: r.s, date: dayOf(r) })).sort((a, b) => b.date - a.date);
}

/* Sugestão: primeiro mais repetições, depois mais peso. */
const lastOf = (id, done) => done.filter(d => d.list.some(e => e.id === id && work(e).length)).sort((a, b) => newest(a, b))[0];
// Parado: 4 treinos ou mais, em pelo menos 3 semanas, com o mesmo peso e sem mais repetições.
function stuck(id, done) {
  const l = [...done].sort(newest).map(d => ({ t: dayOf(d), e: d.list.find(e => e.id === id) })).filter(x => x.e && work(x.e).length), top = x => Math.max(...work(x.e).map(s => s.kg)), run = l.slice(0, l.findIndex(x => top(x) !== top(l[0])) >>> 0);
  const reps = x => work(x.e).filter(s => s.kg === top(x)).reduce((s, x, i, a) => s + x.reps / a.length, 0), old = run.find((x, i) => i > 2 && l[0].t - x.t >= 20.5 * 864e5);
  return !!old && reps(run[0]) <= reps(old) + .01;
}
// Passa um exercício do plano para um lado de cada vez, ou volta aos dois.
// O peso de partida é metade (ou o dobro); nos halteres fica igual, porque cada mão já tinha o seu.
export function flip(e, done) {
  const id = otherWay(e.id), kg = recordOf(e.id, done)?.s.kg || e.kg, st = stepOf(id);
  const start = isDb(id) || !kg || !loaded(id) ? kg : id === baseId(id) ? kg * 2 : Math.max(floorOf(id), Math.floor(kg / 2 / st) * st);
  return { ...e, id, kg: Math.min(start, MAX.kg) };
}
export function advise(e, done, today) {
  const id = e.id, k = kind(id), d = lastOf(id, done), R = e.reps, st = stepOf(id), mk = f => Array.from({ length: e.n }, (_, j) => ({ ...f(j), ok: false }));
  if (!d) return { dir: "new", title: k === "cardio" ? "Primeira vez: vai com calma" : k === "time" ? `Primeira vez: tenta ${R} s` : e.kg ? `Primeira vez: começa com ${kgn(e.kg)} kg` : "Primeira vez: só com o corpo", why: k === "cardio" ? "Deves conseguir falar enquanto fazes." : k === "time" ? "Pára quando perderes a posição." : "Sobe ou desce até sobrarem 2 ou 3 repetições. Da próxima já faço contas com o que fizeres.", sets: mk(() => ({ kg: e.kg, reps: R })), last: [] };
  const L = work(d.list.find(x => x.id === id)), at = j => L[Math.min(j, L.length - 1)], days = Math.round((parseLocalDate(today) - dayOf(d)) / 864e5);
  const top = Math.max(...L.map(s => s.kg)), min = Math.min(...L.map(s => s.reps)), best = Math.max(...L.map(s => s.reps)), rir = L.findLast(s => s.rir != null)?.rir, lo = floorOf(id);
  // Pirâmide (o peso sobe e as repetições descem): conta a série mais pesada e a média, e o desenho mantém-se.
  const pyr = k === "kg" && L.length > 1 && L.at(-1).kg > L[0].kg && L.at(-1).reps < L[0].reps && L.every((s, i) => !i || s.kg >= L[i - 1].kg && s.reps <= L[i - 1].reps);
  const heavy = Math.min(...L.filter(s => s.kg === top).map(s => s.reps)), goal = pyr ? Math.min(R, 8) : R, got = pyr ? heavy : min, rp = j => pyr ? at(j).reps : R;
  const all = L.length >= Math.min(e.n, 2) && got >= goal && (!pyr || L.reduce((s, x) => s + x.reps, 0) / L.length >= R);
  const out = (dir, title, why, f) => ({ dir, title, why, sets: mk(f), last: L });
  if (k === "cardio") return out("same", `Tenta ${at(0).reps + 2} min`, "Mais 2 minutos ao mesmo ritmo.", j => ({ kg: at(j).kg, reps: at(j).reps + 2 }));
  if (k === "time") return min >= R ? out("up", `Tenta ${min + 5} s`, `Aguentaste ${min} s em todas as séries.`, () => ({ kg: top, reps: min + 5 })) : out("same", `Tenta chegar aos ${R} s`, "Ainda não chegaste em todas as séries.", j => ({ kg: at(j).kg, reps: Math.min(R, at(j).reps + 5) }));
  const f = kg => Math.max(Math.min(kg, lo), Math.floor(kg * .9 / st) * st);
  if (days >= 14 && top) return out("down", `Recomeça com ${kgn(f(top))} kg`, `Passaram ${days} dias. Um pouco mais leve para voltares bem.`, j => ({ kg: f(at(j).kg), reps: rp(j) }));
  if (top > lo && !(all && rir !== 0) && stuck(id, done)) return out("down", `Desce para ${kgn(f(top))} kg`, "Estás há 3 semanas no mesmo peso sem melhorar. Baixa um pouco e volta a subir.", j => ({ kg: f(at(j).kg), reps: rp(j) }));
  if (all && rir === 0) return out("same", top ? `Repete ${kgn(top)} kg` : `Repete ${amount(min, id)}`, "Chegaste lá, mas no limite. Sobe quando sobrar pelo menos 1.", j => ({ kg: at(j).kg, reps: pyr ? at(j).reps : Math.max(R, at(j).reps) }));
  if (all && !top) return min >= 15 ? out("up", "Junta peso ou uma versão mais difícil", `Já fazes ${min} em todas as séries.`, () => ({ kg: 0, reps: min + 1 })) : out("up", `Tenta ${min + 1} repetições`, `Fizeste ${min} em todas as séries.`, () => ({ kg: 0, reps: min + 1 }));
  if (all && st / top > .1 && got < goal + 2) return out("same", `Repete ${kgn(top)} kg e tenta ${got + 1}`, `O salto para ${kgn(top + st)} kg é grande. Chega primeiro às ${goal + 2} repetições${pyr ? " na série mais pesada" : ""}.`, j => ({ kg: at(j).kg, reps: pyr ? at(j).reps + 1 : Math.max(min + 1, R) }));
  if (all) return out("up", `Sobe para ${kgn(top + st)} kg`, pyr ? `Fizeste ${heavy} na série mais pesada. Sobem todas ${kgn(st)} kg e as repetições ficam iguais.` : `Fizeste ${min === best ? min : `${min} a ${best}`} repetições em todas as séries.`, j => ({ kg: at(j).kg + st, reps: rp(j) }));
  if (top > lo && best <= R - 4) return out("down", `Desce para ${kgn(Math.max(lo, top - st))} kg`, `Ficaste em ${best}, longe das ${R} repetições.`, j => ({ kg: Math.max(Math.min(at(j).kg, lo), at(j).kg - st), reps: rp(j) }));
  return out("same", top ? `Repete ${kgn(top)} kg` : "Tenta mais uma repetição", pyr ? (heavy < goal ? `Falta chegar às ${goal} na série mais pesada. Tenta mais uma repetição.` : "Falta pouco nas séries mais leves. Tenta mais uma repetição.") : top ? `Falta chegar às ${R} em todas as séries. Tenta mais uma repetição.` : `Falta chegar às ${R} em todas as séries.`, j => ({ kg: at(j).kg, reps: Math.min(Math.max(R, at(j).reps), at(j).reps + 1) }));
}
