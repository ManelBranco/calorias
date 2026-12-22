// welcome.js
// Boas-vindas de uma conta nova: preenche o perfil passo a passo e mostra a app.

import { state, setProfileField, setWelcomed, ACTIVITY_LEVELS, GOALS } from "./state.js";
import { calculateProfile } from "./tdee.js";
import { numberFormatter } from "./utils.js";
import { el } from "./money/moneyFormat.js";
import { t } from "./i18n.js";

const $ = selector => document.querySelector(selector);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const PICKERS = {
  age: { title: "Que idade tens?", unit: "anos", min: 13, max: 100, step: 1 },
  height: { title: "Quanto medes?", unit: "cm", min: 120, max: 220, step: 1 },
  weight: { title: "Quanto pesas?", unit: "kg", min: 35, max: 200, step: 0.5 },
};
const ACTIVITY_BARS = { sedentary: 1, light: 2, moderate: 3, very: 4, athlete: 5 };
const STEPS = ["hello", "gender", "age", "height", "weight", "activity", "goal", "ready"];
const TOUR = [
  { target: ".today-hero", text: "O teu dia num relance: a data, o que vem a seguir e quanto já fizeste." },
  { target: "#captureForm", text: "Escreve ou fala o que tens na cabeça. O Prumo arruma na agenda, nas listas ou no dinheiro." },
  { target: "#flameCard", text: "Faz tudo o que é do dia e a chama acende. Não a deixes apagar." },
  { target: "#bottomNav", text: "Aqui estão o Diário, a Agenda, o Carro e o Dinheiro." },
];

let profile = null;
let step = 0;
let preview = false; // aberta pelo painel: não grava nada

function finish() {
  if (preview) return;
  Object.entries(profile).forEach(([key, value]) => {
    if (state.profile[key] !== value) setProfileField(key, value);
  });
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
  Object.assign(range, { type: "range", min: p.min, max: p.max, step: p.step, value: profile[key] });
  range.setAttribute("aria-label", p.title);
  const show = () => {
    number.textContent = String(profile[key]).replace(".", ",");
    range.value = profile[key];
    range.style.setProperty("--fill", `${((profile[key] - p.min) / (p.max - p.min)) * 100}%`);
  };
  const set = v => { profile[key] = Math.min(p.max, Math.max(p.min, Math.round(v / p.step) * p.step)); show(); };
  range.addEventListener("input", () => set(Number(range.value)));
  const button = (iconPath, label, delta) => {
    const b = el("button", "glass-button");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.innerHTML = `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${iconPath}"></use></svg>`;
    b.addEventListener("click", () => set(profile[key] + delta));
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
  [["male", "Homem"], ["female", "Mulher"]].forEach(([g, label]) => box.append(choice(label, "", profile.gender === g, () => { profile.gender = g; })));
  return box;
}

function body(name) {
  if (name === "hello") {
    const logo = $(".brand-mark").cloneNode(true);
    logo.setAttribute("width", "72");
    logo.setAttribute("height", "72");
    const box = el("div", "welcome-hello");
    box.append(logo);
    return { title: "Bem-vindo ao Prumo", lead: "Comida, agenda, dinheiro e carro num só sítio. Primeiro, conta-nos um pouco sobre ti para calcularmos as tuas calorias.", content: [box], next: "Começar" };
  }
  if (name === "gender") {
    return {
      title: "Como te defines?", lead: "Muda a forma como se calculam as calorias.",
      content: [genderChoices()],
    };
  }
  if (PICKERS[name]) return { title: PICKERS[name].title, lead: "Arrasta ou usa os botões.", content: [picker(name)] };
  if (name === "activity") {
    const box = el("div", "welcome-choices");
    Object.entries(ACTIVITY_LEVELS).forEach(([key, a]) => box.append(choice(a.label, a.description, profile.activity === key, () => { profile.activity = key; }, bars(ACTIVITY_BARS[key]))));
    return { title: "Quanto te mexes?", lead: "Conta o exercício e o dia a dia.", content: [box] };
  }
  if (name === "goal") {
    const box = el("div", "welcome-choices");
    Object.entries(GOALS).forEach(([key, g]) => box.append(choice(g.label, g.description, profile.goal === key, () => { profile.goal = key; })));
    const kcal = el("p", "welcome-kcal");
    kcal.append(el("strong", "", numberFormatter.format(Math.round(calculateProfile(profile).dailyGoal))), el("span", "", " kcal por dia"));
    return { title: "Qual é o teu objetivo?", lead: "Podes mudar quando quiseres no perfil.", content: [box, kcal] };
  }
  return {
    title: "Está tudo pronto", lead: "Queres uma volta rápida pela app? São 4 passos.",
    content: [], next: "Mostrar a app", alt: "Já sei usar",
  };
}

function render() {
  const name = STEPS[step];
  const b = body(name);
  $("#welcomeTitle").textContent = b.title;
  $("#welcomeLead").textContent = b.lead;
  $("#welcomeBody").replaceChildren(...b.content);
  $("#welcomeBack").hidden = step === 0;
  $("#welcomeSkip").hidden = step === STEPS.length - 1;
  $("#welcomeNext").textContent = b.next ?? "Continuar";
  $("#welcomeAlt").hidden = !b.alt;
  if (b.alt) $("#welcomeAlt").textContent = b.alt;
  $("#welcomeProgress").style.setProperty("--step", String(step / (STEPS.length - 1)));
  $("#welcomeProgress").setAttribute("aria-valuenow", String(step + 1));
}

function go(delta) {
  step = Math.min(STEPS.length - 1, Math.max(0, step + delta));
  render();
  const card = $("#welcomeCard");
  if (card.animate && !reducedMotion()) {
    card.animate([{ opacity: 0, transform: `translateX(${delta * 24}px)` }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }
  $("#welcomeTitle").focus();
}

// ---------- Visita guiada ----------

let tourStep = 0;

function placeTour() {
  const t = TOUR[tourStep];
  const target = document.querySelector(t.target);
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
  const t = TOUR[tourStep];
  const target = document.querySelector(t.target);
  target.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  $("#tourText").textContent = t.text;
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
  profile = { ...state.profile };
  step = 0;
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
    if (step < STEPS.length - 1) return go(1);
    finish();
    close();
    return startTour();
  });
  $("#welcomeAlt").addEventListener("click", () => { finish(); close(); });
  $("#welcomeBack").addEventListener("click", () => go(-1));
  $("#welcomeSkip").addEventListener("click", () => { if (!preview) setWelcomed(); close(); });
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
