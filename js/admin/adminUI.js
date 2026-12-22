// adminUI.js
// Painel de admin: números da app (só para contas admin, verificado no servidor)
// e o modo de demonstração para gravar vídeos com dados inventados.

import { isDemo, DEMO_NEXT, DEMO_FLAG, getUserId } from "../state.js";
import { supabase } from "../supabase/supabaseClient.js";
import { todayLocal, numberFormatter, showToast } from "../utils.js";
import { el } from "../money/moneyFormat.js";
import { buildDemoState, normalizeDemo, DEMO_DEFAULTS } from "./demoData.js";
import { openWelcome } from "../welcome.js";
import { locale, t } from "../i18n.js";

const $ = selector => document.querySelector(selector);
const SAVED_FORM = "prumo-demo-form";
const FEATURES = { food: "Diário", agenda: "Agenda", money: "Dinheiro", car: "Carro", water: "Água", habits: "Hábitos", flame: "Chama acesa", timetable: "Horário ligado", push: "Resumo da manhã" };
const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
const shortDate = v => (v ? dateFormat.format(new Date(v.length === 10 ? `${v}T12:00` : v)) : "–");

let admin = false;

// ---------- Números ----------

function tile(value, label) {
  const li = el("li");
  li.append(el("strong", "", numberFormatter.format(value)), el("span", "", label));
  return li;
}

function bars(daily) {
  const max = Math.max(1, ...daily.map(d => d.active));
  const chart = el("div", "admin-bars");
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", `Pessoas ativas por dia nos últimos 30 dias, no máximo ${max}`);
  daily.forEach(d => {
    const bar = el("span");
    bar.style.setProperty("--h", `${(d.active / max) * 100}%`);
    bar.title = `${shortDate(d.date)}: ${d.active} ${d.active === 1 ? "ativa" : "ativas"}, ${d.signups} ${d.signups === 1 ? "conta nova" : "contas novas"}`;
    if (d.signups) bar.dataset.new = "";
    chart.append(bar);
  });
  return chart;
}

function render(s) {
  const u = s.users;
  $("#adminUsers").replaceChildren(
    tile(u.total, "contas"), tile(u.new7, "novas em 7 dias"), tile(u.active1, "ativas hoje e ontem"),
    tile(u.active7, "ativas em 7 dias"), tile(u.active30, "ativas em 30 dias"), tile(s.totals.litDays, "dias de chama acesa"),
  );
  $("#adminChart").replaceChildren(bars(s.daily ?? []));
  $("#adminFeatures").replaceChildren(...Object.entries(FEATURES).map(([key, label]) => {
    const n = s.features[key] ?? 0;
    const li = el("li");
    const track = el("span", "admin-track");
    const fill = el("span");
    fill.style.width = `${u.total ? (n / u.total) * 100 : 0}%`;
    track.append(fill);
    li.append(el("span", "", label), track, el("strong", "", t("{0} de {1}", n, u.total)));
    return li;
  }));
  $("#adminTotals").textContent = `${numberFormatter.format(s.totals.foods)} alimentos, ${numberFormatter.format(s.totals.entries)} entradas na agenda, ${numberFormatter.format(s.totals.transactions)} movimentos de dinheiro, ${numberFormatter.format(s.totals.habits)} hábitos e ${numberFormatter.format(s.totals.restored)} recuperações de chama.`;
  const rows = s.people.map(p => {
    const tr = el("tr");
    [p.email ?? "sem email", shortDate(p.createdAt), shortDate(p.lastActive ?? p.lastSignIn), numberFormatter.format(p.foods), numberFormatter.format(p.litDays)]
      .forEach((v, i) => tr.append(el(i === 0 ? "th" : "td", "", v)));
    if (!p.confirmed) tr.firstChild.append(el("small", "", " por confirmar"));
    return tr;
  });
  $("#adminPeople").replaceChildren(...rows);
  $("#adminUpdated").textContent = `Atualizado às ${new Date().toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`;
}

async function load() {
  $("#adminStatus").textContent = "A carregar…";
  $("#adminStats").hidden = true;
  const { data, error } = await supabase.rpc("admin_stats");
  if (error || !data) {
    $("#adminStatus").textContent = "Não deu para carregar os números. Confirma a ligação e tenta outra vez.";
    return;
  }
  $("#adminStatus").textContent = "";
  $("#adminStats").hidden = false;
  render(data);
}

// ---------- Demonstração ----------

function readForm() {
  const f = $("#demoForm").elements;
  return normalizeDemo({
    flameDays: f.flameDays.value, todayDone: f.todayDone.checked,
    waterGoal: f.waterGoal.value, glasses: f.glasses.value,
    goalCalories: f.goalCalories.value, eatenCalories: f.eatenCalories.value,
    income: String(f.income.value).replace(",", "."), spent: String(f.spent.value).replace(",", "."),
    habits: f.habits.value, habitsDone: f.habitsDone.value,
    tasks: f.tasks.value, tasksDone: f.tasksDone.value, theme: f.theme.value,
  });
}

function fillForm(o) {
  const f = $("#demoForm").elements;
  Object.entries(o).forEach(([k, v]) => {
    if (!f[k]) return;
    if (f[k].type === "checkbox") f[k].checked = v;
    else f[k].value = Array.isArray(v) ? v.join("\n") : String(v).replace(".", ",");
  });
}

function startDemo(event) {
  event.preventDefault();
  const options = readForm();
  try {
    localStorage.setItem(SAVED_FORM, JSON.stringify(options));
    localStorage.setItem(DEMO_NEXT, JSON.stringify(buildDemoState(options, todayLocal())));
    sessionStorage.setItem(DEMO_FLAG, "1");
  } catch {
    showToast("Não deu para preparar a demonstração");
    return;
  }
  window.location.href = window.location.pathname;
}

export function leaveDemo() {
  sessionStorage.removeItem(DEMO_FLAG);
  window.location.href = window.location.pathname;
}

// ---------- Arranque ----------

// Depois do login: só aparece o botão do painel a quem o servidor diz que é admin.
export async function checkAdmin() {
  if (isDemo || !getUserId()) return;
  const { data } = await supabase.rpc("is_admin");
  admin = data === true;
  $("#adminEntry").hidden = !admin;
}

export function init() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVED_FORM) ?? "null"); } catch { /* sem nada guardado */ }
  fillForm(normalizeDemo(saved ?? DEMO_DEFAULTS));
  $("#demoForm").addEventListener("submit", startDemo);
  $("#adminRefresh").addEventListener("click", load);
  $("#adminWelcome").addEventListener("click", () => openWelcome({ asPreview: true }));
  $("#demoLeave").addEventListener("click", leaveDemo);
  document.querySelectorAll('[data-view="adminView"]').forEach(b => b.addEventListener("click", () => {
    if (!isDemo && admin) load();
  }));
  // Na demonstração não há números da conta: só os dados inventados.
  $("#adminStatsBlock").hidden = isDemo;
  $("#demoLeave").hidden = !isDemo;
  $("#demoEntry").hidden = !isDemo;
  $("#demoStart").textContent = isDemo ? "Atualizar a demonstração" : "Abrir a demonstração";
  if (isDemo) document.documentElement.dataset.demo = "";
}
