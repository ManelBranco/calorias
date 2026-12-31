// welcome.js
// Introdução: pergunta o essencial, prepara cada separador com as respostas e mostra a app.
// Nada é gravado antes do fim, e nunca se apaga nem troca o que a pessoa já tem.

import { state, batch, setProfileField, setWelcomed, addWeightEntry, ACTIVITY_LEVELS, GOALS } from "./state.js";
import { calculateProfile } from "./tdee.js";
import { numberFormatter, todayLocal, showToast } from "./utils.js";
import { el, eur } from "./money/moneyFormat.js";
import { t, dayNames, capitalize } from "./i18n.js";
import { updateSettings } from "./agenda/agendaState.js";
import { saveHabit } from "./today/habitsState.js";
import { defaultAreaName, normalizeAreas } from "./today/areasModel.js";
import { saveWorkout } from "./gym/gymState.js";
import { gymDaysFrom, minutes } from "./gym/gymModel.js";
import { startPlan } from "./run/runState.js";
import { activePlan } from "./run/runModel.js";
import { km, longDate } from "./run/runFormat.js";
import { addTransaction, setBudget, addGoal } from "./money/moneyState.js";
import { EXPENSE_CATEGORIES, parseMoneyAmount } from "./money/moneyModel.js";
import { addCar } from "./car/carState.js";
import { FUELS } from "./car/carModel.js";
import { HABIT_IDEAS, RUN_GOALS, FIRST_RUN, MAX_GYM_DAYS, gymPlan, runDraft } from "./welcomePlan.js";

const $ = selector => document.querySelector(selector);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const PICKERS = {
  age: { title: "Que idade tens?", unit: "anos", min: 13, max: 100, step: 1 },
  height: { title: "Quanto medes?", unit: "cm", min: 120, max: 220, step: 1 },
  weight: { title: "Quanto pesas?", unit: "kg", min: 35, max: 200, step: 0.5 },
  water: { title: "Quantos copos de água por dia?", unit: "copos", min: 1, max: 40, step: 1 },
  steps: { title: "Quantos passos queres dar por dia?", unit: "passos", min: 1000, max: 40000, step: 500 },
  sleep: { title: "Quantas horas queres dormir?", unit: "horas", min: 4, max: 12, step: 0.5 },
};
const ACTIVITY_BARS = { sedentary: 1, light: 2, moderate: 3, very: 4, athlete: 5 };
const PROFILE_STEPS = ["gender", "age", "height", "weight", "activity", "goal"];
// Cada assunto escolhido abre as suas perguntas.
const SECTIONS = [
  { id: "food", label: "Comida, água e sono", note: "Calorias, copos de água e horas de sono", steps: ["water", "sleep"], done: () => false },
  { id: "habits", label: "Objetivos e hábitos", note: "O que queres melhorar e fazer todos os dias", steps: ["focus", "habits"], done: () => false },
  { id: "gym", label: "Ginásio", note: "Um plano com os dias e os exercícios", steps: ["gym"], done: () => state.gym.workouts.length > 0 },
  { id: "run", label: "Corrida", note: "Um plano semana a semana", steps: ["run"], done: () => !!activePlan(state.run.plans) },
  { id: "steps", label: "Passos", note: "Um objetivo para cada dia", steps: ["steps"], done: () => !!state.agenda.settings.stepGoal },
  { id: "money", label: "Dinheiro", note: "Quanto recebes, quanto queres gastar e poupar", steps: ["money", "saving"], done: () => state.money.budgets.length > 0 || state.money.goals.length > 0 || state.money.transactions.length > 0 },
  { id: "car", label: "Carro", note: "Para juntar abastecimentos e despesas", steps: ["car"], done: () => state.car.cars.length > 0 },
];
const TOUR = [
  { target: ".today-hero", text: "O teu dia num relance: a data, o que vem a seguir e quanto já fizeste." },
  { target: "#captureForm", text: "Escreve ou fala o que tens na cabeça. O Prumo arruma na agenda, nas listas ou no dinheiro." },
  { target: "#flameCard", text: "Faz tudo o que é do dia e a chama acende. Não a deixes apagar." },
  { target: "#bottomNav", text: "Aqui estão o Diário, a Agenda, a Corrida, o Ginásio, o Carro e o Dinheiro." },
];

let d = null; // as respostas, só em memória até ao fim
let answered = new Set(); // passos com resposta; os saltados não gravam nada
let at = "hello";
let preview = false; // aberta pelo painel: não grava nada

const steps = () => ["hello", ...PROFILE_STEPS, "sections", ...SECTIONS.filter(s => d.sections.has(s.id)).flatMap(s => s.steps), "ready"];
const has = name => answered.has(name) && steps().includes(name);

function newAnswers() {
  const { waterGoal, sleepMinutes } = state.agenda.settings;
  return {
    ...state.profile, weight: state.weightHistory.at(-1)?.weight ?? state.profile.weight, water: waterGoal, sleep: sleepMinutes / 60, steps: 8000,
    sections: new Set(), areas: new Map(), habits: new Set(), ownHabit: "",
    gym: { days: new Set(), home: false, trained: false, time: "" },
    run: { goalKm: 5, runs: false, nowKm: "", nowMin: "", perWeek: 3 },
    income: "", budgets: {}, saving: { name: "", target: "", saved: "", deadline: "" },
    car: { make: "", model: "", fuel: "gasolina", km: "" },
  };
}

// ---------- Contas ----------

const number = v => { const s = String(v).trim().replace(/\s/g, "").replace(",", "."); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
const amount = v => (Number.isNaN(number(v)) ? null : parseMoneyAmount(number(v)));
const badAmount = v => String(v).trim() !== "" && amount(v) === null;
const workouts = () => gymPlan({ ...d.gym, days: [...d.gym.days] });
function runNow() {
  const now = d.run.runs ? { nowKm: number(d.run.nowKm), nowMin: number(d.run.nowMin) } : FIRST_RUN;
  // Os dias de pernas escolhidos no passo do ginásio já contam aqui.
  const gym = has("gym") && d.gym.days.size ? gymDaysFrom(workouts()) : state.agenda.settings.gymDays;
  return runDraft({ goalKm: d.run.goalKm, perWeek: d.run.perWeek, startDate: todayLocal(), ...now }, gym);
}
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const newHabits = () => {
  const own = d.ownHabit.replace(/\s+/g, " ").trim();
  const list = [...HABIT_IDEAS.filter(h => d.habits.has(h.name)).map(h => ({ ...h, name: t(h.name) })), ...(own ? [{ name: own }] : [])];
  return list.filter((h, i) => !state.habits.some(x => sameName(x.name, h.name)) && list.findIndex(x => sameName(x.name, h.name)) === i);
};

// O que falta ou está errado em cada passo; vazio = pode seguir.
const CHECKS = {
  gym: () => (d.gym.days.size ? "" : "Escolhe pelo menos um dia."),
  run: () => ({ numbers: "Escreve quantos quilómetros corres hoje (1 ou mais) e em quantos minutos.", reached: "Isso já consegues. Escolhe mais quilómetros.", long: "Ainda é longe para um só plano. Escolhe uma distância mais curta." })[runNow().error] ?? "",
  money: () => ([d.income, ...Object.values(d.budgets)].some(badAmount) ? "Confirma os valores. Usa só números." : ""),
  saving: () => {
    const { name, target, saved } = d.saving;
    if (![name, target, saved].some(v => v.trim())) return "";
    if (!name.trim() || amount(target) === null) return "Escreve o nome e quanto queres juntar.";
    return saved.trim() && Number.isNaN(number(saved)) ? "Confirma os valores. Usa só números." : "";
  },
  car: () => {
    if (!d.car.make.trim() || !d.car.model.trim()) return "Escreve a marca e o modelo.";
    return d.car.km.trim() && !Number.isInteger(number(d.car.km)) ? "Escreve os quilómetros só com números." : "";
  },
};

// ---------- Gravar ----------

function saveAreas() {
  const now = normalizeAreas(state.agenda.settings.areas);
  const next = now.map(a => {
    const goal = (d.areas.get(a.id) ?? "").trim();
    return goal && !a.goals.some(g => sameName(g, goal)) ? { ...a, goals: [...a.goals, goal] } : a;
  });
  // A ordem é a prioridade: só se mexe se a pessoa ainda não tinha arrumado as áreas.
  const picked = [...d.areas.keys()], place = a => (picked.includes(a.id) ? picked.indexOf(a.id) : 99);
  const fresh = JSON.stringify(now) === JSON.stringify(normalizeAreas(null));
  updateSettings({ areas: fresh ? [...next].sort((a, b) => place(a) - place(b)) : next });
}

// Um passo de cada vez: se um falhar, os outros ficam guardados à mesma.
const SAVES = {
  gender: () => setField("gender"), age: () => setField("age"), height: () => setField("height"), activity: () => setField("activity"), goal: () => setField("goal"),
  weight: () => {
    setField("weight");
    if (state.weightHistory.at(-1)?.weight !== d.weight) addWeightEntry({ date: todayLocal(), weight: d.weight });
  },
  // Quem não quer registar comida nem água não perde a chama por isso.
  sections: () => { if (d.sections.size && !d.sections.has("food") && !state.items.length && !state.water.length) updateSettings({ streakFood: false, streakWater: false }); },
  water: () => updateSettings({ waterGoal: d.water }),
  sleep: () => updateSettings({ sleepMinutes: d.sleep * 60 }),
  steps: () => updateSettings({ stepGoal: d.steps }),
  focus: () => { if (d.areas.size) saveAreas(); },
  habits: () => newHabits().forEach(h => saveHabit(h)),
  // O ginásio vem antes da corrida (ver SECTIONS), para o plano fugir aos dias de pernas.
  gym: () => workouts().forEach(w => saveWorkout({ ...w, name: t(w.name) })),
  run: () => startPlan(runNow().plan),
  money: () => {
    if (amount(d.income)) addTransaction({ kind: "income", category: "salario", amount: amount(d.income), date: todayLocal() });
    Object.entries(d.budgets).forEach(([category, v]) => { if (amount(v)) setBudget(category, amount(v)); });
  },
  saving: () => { if (d.saving.name.trim()) addGoal({ name: d.saving.name, target: amount(d.saving.target), saved: amount(d.saving.saved) ?? 0, deadline: d.saving.deadline || null }); },
  car: () => addCar({ make: d.car.make, model: d.car.model, fuel: d.car.fuel, initialKm: number(d.car.km) || 0 }),
};
function setField(key) { if (state.profile[key] !== d[key]) setProfileField(key, d[key]); }

function saveAll() {
  let ok = true;
  steps().filter(name => SAVES[name] && answered.has(name)).forEach(name => {
    try { SAVES[name](); } catch (err) { ok = false; console.error("Introdução:", name, err); }
  });
  return ok;
}

function finish() {
  if (preview) return;
  const ok = batch(saveAll);
  if (!ok) showToast("Não deu para guardar tudo. Vê o que falta em cada separador.");
  else if (answered.size) showToast("Está tudo guardado");
  setWelcomed();
}

function close() {
  const box = $("#welcome");
  box.hidden = true;
  document.body.classList.remove("welcome-open");
}

// ---------- Passos ----------

function choice(label, note, selected, onPick, extra) {
  const b = el("button", "welcome-choice");
  b.type = "button";
  b.setAttribute("aria-pressed", String(selected));
  if (extra) b.append(extra);
  const text = el("span");
  text.append(el("strong", "", label));
  if (note) text.append(el("small", "", note));
  b.append(text);
  b.addEventListener("click", () => { onPick(); render(); });
  return b;
}

function picker(key) {
  const p = PICKERS[key];
  const wrap = el("div", "welcome-picker");
  const value = el("p", "welcome-value");
  const number = el("strong");
  value.append(number, el("span", "", ` ${p.unit}`));
  const range = el("input");
  Object.assign(range, { type: "range", min: p.min, max: p.max, step: p.step, value: d[key] });
  range.setAttribute("aria-label", p.title);
  const show = () => {
    number.textContent = String(d[key]).replace(".", ",");
    range.value = d[key];
    range.style.setProperty("--fill", `${((d[key] - p.min) / (p.max - p.min)) * 100}%`);
  };
  const set = v => { d[key] = Math.min(p.max, Math.max(p.min, Math.round(v / p.step) * p.step)); show(); };
  range.addEventListener("input", () => set(Number(range.value)));
  const button = (iconPath, label, delta) => {
    const b = el("button", "glass-button");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.innerHTML = `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${iconPath}"></use></svg>`;
    b.addEventListener("click", () => set(d[key] + delta));
    return b;
  };
  const row = el("div", "welcome-picker-row");
  row.append(button("minus", t("Menos {0}", t(p.unit)), -p.step), value, button("plus", t("Mais {0}", t(p.unit)), p.step));
  wrap.append(row, range);
  show();
  return wrap;
}

function bars(n) {
  const b = el("span", "welcome-bars");
  b.setAttribute("aria-hidden", "true");
  for (let i = 1; i <= 5; i++) b.append(el("i", i <= n ? "on" : ""));
  return b;
}

function genderChoices() {
  const box = el("div", "welcome-choices is-two");
  [["male", "Homem"], ["female", "Mulher"]].forEach(([g, label]) => box.append(choice(label, "", d.gender === g, () => { d.gender = g; })));
  return box;
}

// Botões de escolher um ou vários, sem voltar a desenhar o ecrã.
function choices(list, { cls = "run-choice", pressed, onPick }) {
  const box = el("div", cls);
  const sync = () => box.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(pressed(list[i].v))));
  list.forEach(({ v, label, name }) => {
    const b = el("button", "", label);
    b.type = "button";
    if (name) b.setAttribute("aria-label", name);
    b.addEventListener("click", () => { onPick(v); sync(); });
    box.append(b);
  });
  sync();
  return box;
}

function group(title, ...content) {
  const f = el("fieldset", "run-field");
  f.append(el("legend", "", title), ...content);
  return f;
}

function field(label, value, onInput, attrs = {}) {
  const box = el("label", "", label);
  const input = el("input");
  Object.assign(input, { type: "text", autocomplete: "off", value, ...attrs });
  input.addEventListener("input", () => onInput(input.value));
  box.append(input);
  return box;
}
const pair = (...content) => { const p = el("div", "welcome-pair"); p.append(...content); return p; };
const form = (...content) => { const f = el("div", "welcome-form"); f.append(...content); return f; };
const decimal = { inputMode: "decimal", placeholder: "0" };

function sectionsStep() {
  const box = el("div", "welcome-choices");
  SECTIONS.forEach(s => {
    const done = s.done();
    const b = choice(s.label, done ? "Já está preenchido. Muda no separador." : s.note, d.sections.has(s.id), () => { if (!d.sections.delete(s.id)) d.sections.add(s.id); });
    b.disabled = done;
    box.append(b);
  });
  return { title: "O que queres organizar?", lead: "Escolhe um ou vários. Só te pergunto sobre esses, e o resto da app fica na mesma.", content: [box] };
}

function focusStep() {
  const box = el("div", "welcome-form");
  normalizeAreas(state.agenda.settings.areas).filter(a => !a.paused).forEach(a => {
    const name = a.name ?? defaultAreaName(a.id);
    const row = el("div", "welcome-area");
    const input = el("input");
    Object.assign(input, { type: "text", maxLength: 140, placeholder: "Um objetivo (opcional)", value: d.areas.get(a.id) ?? "", autocomplete: "off", hidden: !d.areas.has(a.id) });
    input.setAttribute("aria-label", t("Objetivo: {0}", t(name)));
    input.addEventListener("input", () => d.areas.set(a.id, input.value));
    const b = el("button", "welcome-choice");
    b.type = "button";
    b.append(el("strong", "", name));
    b.setAttribute("aria-pressed", String(d.areas.has(a.id)));
    b.addEventListener("click", () => {
      if (!d.areas.delete(a.id)) d.areas.set(a.id, input.value);
      input.hidden = !d.areas.has(a.id);
      b.setAttribute("aria-pressed", String(d.areas.has(a.id)));
    });
    row.append(b, input);
    box.append(row);
  });
  return { title: "O que queres melhorar?", lead: "Começa pelo mais importante. Podes escrever um objetivo para cada área.", content: [box] };
}

function habitsStep() {
  const box = choices(HABIT_IDEAS.map(h => ({ v: h.name, label: h.name })), {
    cls: "habit-ideas", pressed: v => d.habits.has(v), onPick: v => { if (!d.habits.delete(v)) d.habits.add(v); },
  });
  return {
    title: "Que hábitos queres criar?", lead: "Dois ou três chegam para começar. Aparecem todos os dias no Hoje.",
    content: [form(box, field("Outro", d.ownHabit, v => { d.ownHabit = v; }, { maxLength: 60, placeholder: "Ex.: Regar as plantas" }))],
  };
}

const DAY_KEYS = [1, 2, 3, 4, 5, 6, 0]; // a semana começa à segunda
function gymStep() {
  const out = el("div", "run-result");
  out.setAttribute("role", "status");
  const letters = dayNames("narrow"), names = dayNames();
  const show = () => {
    out.replaceChildren(...(d.gym.days.size ? workouts().map(w => {
      const p = el("p", "welcome-workout");
      p.append(el("strong", "", w.name), el("span", "", `${w.days.map(i => names[DAY_KEYS[i]]).join(", ")} · ${w.ex.length} ${t("exercícios")} · ${minutes(w.ex)}\u00a0min`));
      return p;
    }) : [el("p", "", "Escolhe os dias para veres o plano.")]));
  };
  const days = choices(DAY_KEYS.map((k, i) => ({ v: i, label: letters[k], name: capitalize(names[k]) })), {
    cls: "day-picker", pressed: v => d.gym.days.has(v),
    onPick: v => { if (!d.gym.days.delete(v) && d.gym.days.size < MAX_GYM_DAYS) d.gym.days.add(v); show(); },
  });
  const two = (key, a, b) => choices([{ v: false, label: a }, { v: true, label: b }], { cls: "run-choice is-two", pressed: v => d.gym[key] === v, onPick: v => { d.gym[key] = v; show(); } });
  show();
  return {
    title: "Quando queres treinar?", lead: "Preparo os treinos. Depois mudas o que quiseres no Ginásio.",
    content: [form(
      group("Onde", two("home", "No ginásio", "Em casa, sem material")), group("Experiência", two("trained", "Estou a começar", "Já treino")),
      group(t("Dias"), days, el("p", "settings-note", "Deixa pelo menos um dia para descansar.")),
      field("A que horas (opcional)", d.gym.time, v => { d.gym.time = v; }, { type: "time" }), out,
    )],
  };
}

function runStep() {
  const out = el("div", "run-result");
  out.setAttribute("role", "status");
  const now = pair(
    field("Distância (km)", d.run.nowKm, v => { d.run.nowKm = v; show(); }, { inputMode: "decimal", placeholder: "Ex.: 3" }),
    field("Tempo (min)", d.run.nowMin, v => { d.run.nowMin = v; show(); }, { inputMode: "decimal", placeholder: "Ex.: 21" }),
  );
  function show() {
    now.hidden = !d.run.runs;
    const r = runNow();
    const say = (title, text) => out.replaceChildren(el("strong", "", title), el("p", "", text));
    if (r.plan) return say(t("{0} semanas", r.weeks), `${d.run.runs ? "" : `${t("Começas com 1 km devagar. Podes caminhar quando precisares.")} `}${t("Acabas a {0}.", longDate(r.endDate))}`);
    if (r.error === "reached") return say(t("Isso já consegues"), t("Escolhe mais quilómetros."));
    if (r.error === "long") return say(t("Ainda é longe"), r.fits ? t("Começa por {0} km e depois faz outro plano.", km(r.fits)) : t("Escolhe uma distância mais curta."));
    return say(t("Falta um dado"), t("Escreve quantos quilómetros corres hoje e em quanto tempo."));
  }
  const pickOne = (key, list, cls) => choices(list, { cls, pressed: v => d.run[key] === v, onPick: v => { d.run[key] = v; show(); } });
  show();
  return {
    title: "Até onde queres correr?", lead: "O plano sobe devagar e aparece no Hoje e na Agenda.",
    content: [form(
      group("Quero correr", pickOne("goalKm", RUN_GOALS.map(v => ({ v, label: `${km(v)} km` })), "run-choice is-four")),
      group("Hoje", pickOne("runs", [{ v: false, label: "Ainda não corro" }, { v: true, label: "Já corro" }], "run-choice is-two"), now),
      group("Corridas por semana", pickOne("perWeek", [2, 3, 4].map(v => ({ v, label: String(v) })), "run-choice")), out,
    )],
  };
}

function moneyStep() {
  const grid = pair(...EXPENSE_CATEGORIES.map(c => field(c.label, d.budgets[c.id] ?? "", v => { d.budgets[c.id] = v; }, decimal)));
  return {
    title: "Como é o teu mês?", lead: "Preenche só o que souberes. O resto fica sem limite.",
    content: [form(
      field("Quanto recebeste este mês (€)", d.income, v => { d.income = v; }, decimal), el("p", "settings-note", "Fica nos movimentos deste mês, em Salário/Mesada."),
      group("Quanto queres gastar por mês (€)", grid),
    )],
  };
}

function savingStep() {
  const s = d.saving, set = key => v => { s[key] = v; };
  return {
    title: "Estás a juntar para alguma coisa?", lead: "Uma viagem, a carta, um computador. Se não, salta.",
    content: [form(
      field("Nome", s.name, set("name"), { maxLength: 40, placeholder: "Ex.: Viagem" }),
      pair(field("Meta (€)", s.target, set("target"), decimal), field("Já poupado (€)", s.saved, set("saved"), decimal)),
      field("Data limite (opcional)", s.deadline, set("deadline"), { type: "date" }),
    )],
  };
}

function carStep() {
  const c = d.car, set = key => v => { c[key] = v; };
  return {
    title: "Qual é o teu carro?", lead: "A foto, o seguro e a inspeção juntas depois, no Carro.",
    content: [form(
      pair(field("Marca", c.make, set("make"), { maxLength: 40, placeholder: "Ex.: Renault" }), field("Modelo", c.model, set("model"), { maxLength: 60, placeholder: "Ex.: Clio 1.2" })),
      group("Combustível", choices(Object.entries(FUELS).map(([v, label]) => ({ v, label })), { pressed: v => c.fuel === v, onPick: set("fuel") })),
      field("Quilómetros de hoje", c.km, set("km"), { inputMode: "numeric", placeholder: "0" }),
    )],
  };
}

const BODIES = { sections: sectionsStep, focus: focusStep, habits: habitsStep, gym: gymStep, run: runStep, money: moneyStep, saving: savingStep, car: carStep };

// O que vai ficar preparado, para a pessoa confirmar antes de guardar.
function summary() {
  const out = [];
  const put = (label, value) => { if (value) out.push([label, value]); };
  if (PROFILE_STEPS.some(has)) put("Calorias", t("{0} kcal por dia", numberFormatter.format(Math.round(calculateProfile({ ...state.profile, ...Object.fromEntries(PROFILE_STEPS.filter(has).map(k => [k, d[k]])) }).dailyGoal))));
  if (has("water")) put("Água", t(d.water === 1 ? "{0} copo por dia" : "{0} copos por dia", d.water));
  if (has("sleep")) put("Sono", t("{0} horas", String(d.sleep).replace(".", ",")));
  if (has("focus")) put("Áreas", [...d.areas.keys()].map(id => t(state.agenda.settings.areas.find(a => a.id === id)?.name ?? defaultAreaName(id))).join(", "));
  if (has("habits")) put("Hábitos", newHabits().map(h => h.name).join(", "));
  if (has("gym")) put("Ginásio", workouts().map(w => t(w.name)).join(", "));
  if (has("run")) { const r = runNow(); if (r.plan) put("Corrida", t("{0} km em {1} semanas", km(r.plan.goalKm), r.weeks)); }
  if (has("steps")) put("Passos", t("{0} por dia", numberFormatter.format(d.steps)));
  if (has("money")) {
    const total = Object.values(d.budgets).reduce((s, v) => s + (amount(v) ?? 0), 0);
    if (total) put("Limite por mês", eur(total));
    if (amount(d.income)) put("Recebido este mês", eur(amount(d.income)));
  }
  if (has("saving")) put("Poupança", d.saving.name.trim());
  if (has("car")) put("Carro", `${d.car.make.trim()} ${d.car.model.trim()}`);
  const list = el("dl", "welcome-summary");
  out.forEach(([k, v]) => { const row = el("div"), value = el("dd", "", v); value.translate = false; row.append(el("dt", "", k), value); list.append(row); });
  return out.length ? [list] : [];
}

function body(name) {
  if (name === "hello") {
    const logo = $(".brand-mark").cloneNode(true);
    logo.setAttribute("width", "72");
    logo.setAttribute("height", "72");
    const box = el("div", "welcome-hello");
    box.append(logo);
    return { title: "Bem-vindo ao Prumo", lead: "Responde a umas perguntas e a app fica pronta para ti: objetivos, hábitos, treinos e dinheiro. Podes saltar o que quiseres.", content: [box], next: "Começar" };
  }
  if (name === "gender") {
    return {
      title: "Como te defines?", lead: "Muda a forma como se calculam as calorias.",
      content: [genderChoices()],
    };
  }
  if (BODIES[name]) return BODIES[name]();
  if (PICKERS[name]) return { title: PICKERS[name].title, lead: "Arrasta ou usa os botões.", content: [picker(name)] };
  if (name === "activity") {
    const box = el("div", "welcome-choices");
    Object.entries(ACTIVITY_LEVELS).forEach(([key, a]) => box.append(choice(a.label, a.description, d.activity === key, () => { d.activity = key; }, bars(ACTIVITY_BARS[key]))));
    return { title: "Quanto te mexes?", lead: "Conta o exercício e o dia a dia.", content: [box] };
  }
  if (name === "goal") {
    const box = el("div", "welcome-choices");
    Object.entries(GOALS).forEach(([key, g]) => box.append(choice(g.label, g.description, d.goal === key, () => { d.goal = key; })));
    const kcal = el("p", "welcome-kcal");
    kcal.append(el("strong", "", numberFormatter.format(Math.round(calculateProfile(d).dailyGoal))), el("span", "", " kcal por dia"));
    return { title: "Qual é o teu objetivo?", lead: "Podes mudar quando quiseres no perfil.", content: [box, kcal] };
  }
  return {
    title: "Está tudo pronto", lead: "Confirma e guarda. Depois mudas tudo em cada separador.",
    content: summary(), next: "Guardar e ver a app", alt: "Guardar sem a visita",
  };
}

function render() {
  const list = steps(), i = list.indexOf(at);
  const b = body(at);
  $("#welcomeTitle").textContent = b.title;
  $("#welcomeLead").textContent = b.lead;
  $("#welcomeBody").replaceChildren(...b.content);
  $("#welcomeError").textContent = "";
  $("#welcomeBack").hidden = i === 0;
  $("#welcomeSkip").hidden = at === "ready";
  $("#welcomeSkip").textContent = at === "hello" ? "Agora não" : "Saltar";
  $("#welcomeNext").textContent = b.next ?? "Continuar";
  const alt = b.alt ?? (answered.size ? "Guardar e acabar depois" : "");
  $("#welcomeAlt").hidden = !alt;
  if (alt) $("#welcomeAlt").textContent = alt;
  $("#welcomeProgress").style.setProperty("--step", String(i / (list.length - 1)));
  $("#welcomeProgress").setAttribute("aria-valuemax", String(list.length));
  $("#welcomeProgress").setAttribute("aria-valuenow", String(i + 1));
}

function go(delta) {
  const list = steps();
  at = list[Math.min(list.length - 1, Math.max(0, list.indexOf(at) + delta))];
  render();
  const card = $("#welcomeCard");
  if (card.animate && !reducedMotion()) {
    card.animate([{ opacity: 0, transform: `translateX(${delta * 24}px)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }
  $("#welcomeTitle").focus({ preventScroll: true });
  $("#welcome").scrollTop = 0;
}

// Guarda a resposta deste passo, se estiver completa.
function accept() {
  const problem = CHECKS[at]?.() ?? "";
  $("#welcomeError").textContent = problem;
  if (!problem) answered.add(at);
  return !problem;
}

// ---------- Visita guiada ----------

let tourStep = 0;

function placeTour() {
  const stop = TOUR[tourStep];
  const target = document.querySelector(stop.target);
  const r = target.getBoundingClientRect();
  const spot = $("#tourSpot");
  const pad = 6;
  Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
  const bubble = $("#tourBubble");
  const below = r.top + r.height / 2 < window.innerHeight / 2;
  const top = below ? Math.min(r.bottom + 14, window.innerHeight - bubble.offsetHeight - 12) : Math.max(12, r.top - bubble.offsetHeight - 14);
  bubble.style.top = `${top}px`;
}

function showTour() {
  const stop = TOUR[tourStep];
  const target = document.querySelector(stop.target);
  target.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  $("#tourText").textContent = stop.text;
  $("#tourCount").textContent = t("{0} de {1}", tourStep + 1, TOUR.length);
  $("#tourNext").textContent = tourStep === TOUR.length - 1 ? "Começar" : "Seguinte";
  $("#tour").hidden = false;
  setTimeout(placeTour, reducedMotion() ? 0 : 380);
  placeTour();
  $("#tourNext").focus();
}

function endTour() {
  $("#tour").hidden = true;
  window.scrollTo(0, 0);
}

function startTour() {
  document.querySelector('.bottom-nav [data-view="todayView"]').click();
  tourStep = 0;
  showTour();
}

// ---------- Arranque ----------

export function openWelcome({ asPreview = false } = {}) {
  preview = asPreview;
  d = newAnswers();
  answered = new Set();
  at = "hello";
  render();
  $("#welcome").hidden = false;
  document.body.classList.add("welcome-open");
  $("#welcomeTitle").focus();
}

// Mostra as boas-vindas só a quem ainda não as viu.
export function maybeWelcome() {
  if (!state.welcomed && $("#welcome").hidden) openWelcome();
}

export function init() {
  $("#welcomeNext").addEventListener("click", () => {
    if (at === "hello") return go(1);
    if (at !== "ready") return accept() && go(1);
    finish();
    close();
    return startTour();
  });
  $("#welcomeAlt").addEventListener("click", () => { finish(); close(); });
  $("#welcomeBack").addEventListener("click", () => go(-1));
  $("#welcomeSkip").addEventListener("click", () => {
    if (at !== "hello") { answered.delete(at); return go(1); }
    if (!preview) setWelcomed();
    return close();
  });
  // Ao corrigir, o aviso sai.
  ["input", "click"].forEach(type => $("#welcomeBody").addEventListener(type, () => { $("#welcomeError").textContent = ""; }));
  $("#setupButton").addEventListener("click", () => {
    $("#closeAgendaSettingsButton").click();
    openWelcome();
  });
  $("#tourNext").addEventListener("click", () => {
    if (tourStep === TOUR.length - 1) return endTour();
    tourStep += 1;
    return showTour();
  });
  $("#tourSkip").addEventListener("click", endTour);
  window.addEventListener("resize", () => { if (!$("#tour").hidden) placeTour(); });
  window.addEventListener("scroll", () => { if (!$("#tour").hidden) placeTour(); }, { passive: true });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("#tour").hidden) endTour();
  });
}
