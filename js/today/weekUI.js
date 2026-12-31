// weekUI.js
// Resumo da semana: janela com os números e imagem para partilhar.
// A imagem é desenhada no aparelho e não leva dinheiro nem calorias.

import { state } from "../state.js";
import { createDialog } from "../car/dialogs.js";
import { icon } from "../icons.js";
import { el, eur } from "../money/moneyFormat.js";
import { todayLocal, parseLocalDate, addDays, numberFormatter, showToast } from "../utils.js";
import { weekRange, weekSummary, isSummaryDay } from "./weekModel.js";
import { streakInfo } from "./streakModel.js";
import { locale, lang, t, translateText, dayNames, monthNames } from "../i18n.js";

const $ = selector => document.querySelector(selector);
const MONTHS = lang === "pt" ? ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] : monthNames();
const litersFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
let dialog = null;

function summaryFor(range, today) {
  const { entries, listItems, settings } = state.agenda;
  return weekSummary({
    items: state.items, water: state.water, entries, listItems, transactions: state.money.transactions,
    refuels: state.car.refuels, carExpenses: state.car.expenses, auto: { diary: settings.moneyAutoDiary, car: settings.moneyAutoCar },
    habits: state.habits, checks: state.habitChecks, streakDays: state.streakDays,
  }, range, today);
}

function rangeLabel({ start, end }) {
  const a = parseLocalDate(start);
  const b = parseLocalDate(end);
  const month = d => MONTHS[d.getMonth()];
  return a.getMonth() === b.getMonth()
    ? t("{0} a {1} de {2}", a.getDate(), b.getDate(), month(b))
    : t("{0} de {1} a {2} de {3}", a.getDate(), month(a), b.getDate(), month(b));
}

export function renderTeaser(today) {
  $("#weekTeaser").hidden = !isSummaryDay(today);
  $("#weekTeaserText").textContent = rangeLabel(weekRange(today));
}

function stat(iconName, value, unit, label) {
  const li = el("li");
  const strong = el("strong", "", value);
  if (unit) strong.append(el("small", "", ` ${unit}`));
  li.append(icon(iconName), strong, el("span", "", label));
  return li;
}

function moneyNote(now, before) {
  if (!before.spent) return "gastos";
  const diff = now.spent - before.spent;
  return Math.abs(diff) < 1 ? "gastos, como na anterior" : t(diff < 0 ? "gastos, {0} a menos que na anterior" : "gastos, {0} a mais que na anterior", eur(Math.abs(diff)));
}

export function openWeek() {
  const today = todayLocal();
  const range = weekRange(today);
  const s = summaryFor(range, today);
  const before = summaryFor({ start: addDays(range.start, -7), end: addDays(range.end, -7) }, today);
  $("#weekRange").textContent = rangeLabel(range);
  $("#weekLead").textContent = s.complete
    ? t(s.days === 1 ? "{0} de {1} dia com a chama acesa" : "{0} de {1} dias com a chama acesa", s.complete, s.days)
    : "Ainda sem dias com a chama acesa";
  $("#weekStats").replaceChildren(
    stat("utensils", s.foodDays ? numberFormatter.format(s.calories) : "–", s.foodDays ? "kcal" : "", s.foodDays ? t(s.foodDays === 1 ? "por dia, em {0} dia registado" : "por dia, em {0} dias registados", s.foodDays) : "sem refeições registadas"),
    stat("wallet", eur(s.spent), "", moneyNote(s, before)),
    stat("droplet", litersFormatter.format(s.liters), "L", "de água"),
    stat("check", String(s.tasksDone), s.tasksTotal ? t("de {0}", s.tasksTotal) : "", s.tasksDone === 1 && !s.tasksTotal ? "tarefa feita" : "tarefas feitas"),
    stat("repeat", String(s.habitsDone), "", s.habitsDone === 1 ? "hábito cumprido" : "hábitos cumpridos"),
  );
  dialog.open($("#weekShare"));
}

// ---------- Imagem ----------

function flamePath(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  const outer = ctx.createLinearGradient(0, 2, 0, 22);
  outer.addColorStop(0, "#ff5a1f");
  outer.addColorStop(1, "#ffb531");
  ctx.fillStyle = outer;
  ctx.fill(new Path2D($("#flameIcon .flame-outer").getAttribute("d")));
  ctx.fillStyle = "#ffe08a";
  ctx.fill(new Path2D($("#flameIcon .flame-inner").getAttribute("d")));
  ctx.restore();
}

async function drawImage() {
  const today = todayLocal();
  const range = weekRange(today);
  const s = summaryFor(range, today);
  const { count } = streakInfo(state.streakDays, today);
  await Promise.all(["500 40px Geist", "700 40px Geist"].map(f => document.fonts.load(f)));
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, "#1b55cf");
  bg.addColorStop(1, "#08245f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W, 0, 0, W, 0, 900);
  glow.addColorStop(0, "rgba(90,160,255,0.55)");
  glow.addColorStop(1, "rgba(90,160,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const text = (value, x, y, size, weight = 500, color = "#fff", spacing = 0) => {
    value = translateText(value);
    ctx.font = `${weight} ${size}px Geist, sans-serif`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
    return ctx.measureText(value).width;
  };
  text("A minha semana", 80, 150, 68, 700, "#fff", -2);
  text(rangeLabel(range), 80, 212, 38, 500, "#cfe0ff");

  flamePath(ctx, 56, 290, 280);
  const w = text(String(count), 370, 510, 230, 700, "#fff", -12);
  text(count === 1 ? t("dia") : t("dias"), 370 + w + 22, 510, 64, 700, "#fff", -2);
  text("de chama acesa", 374, 572, 38, 500, "#cfe0ff");

  const stats = [
    [`${s.complete}/${s.days}`, "dias de chama"],
    [`${litersFormatter.format(s.liters)} L`, "de água"],
    [String(s.tasksDone), s.tasksDone === 1 ? "tarefa feita" : "tarefas feitas"],
    [String(s.habitsDone), s.habitsDone === 1 ? "hábito cumprido" : "hábitos cumpridos"],
  ];
  stats.forEach(([value, label], i) => {
    const x = 80 + (i % 2) * 470;
    const y = 690 + Math.floor(i / 2) * 245;
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.strokeStyle = "rgba(190,220,255,0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, 450, 225, 44);
    else ctx.rect(x, y, 450, 225);
    ctx.fill();
    ctx.stroke();
    text(value, x + 40, y + 118, 84, 700, "#fff", -3);
    text(label, x + 40, y + 172, 34, 500, "#cfe0ff");
  });
  text("Prumo", 80, 1270, 46, 700, "#fff", -1);
  ctx.textAlign = "right";
  text("manelbranco.github.io/calorias", 1000, 1268, 32, 500, "#cfe0ff");
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error("imagem"))), "image/png"));
}

// Feita ao abrir a janela: no iPhone a partilha tem de sair logo a seguir ao toque.
let ready = null;

async function share() {
  const button = $("#weekShare");
  button.disabled = true;
  try {
    const blob = await ready;
    const file = new File([blob], "a-minha-semana.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
    } else {
      const url = URL.createObjectURL(blob);
      const a = el("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast("Imagem guardada");
    }
  } catch (err) {
    if (err?.name !== "AbortError") showToast("Não deu para partilhar agora");
  } finally {
    button.disabled = false;
  }
}

export function init() {
  dialog = createDialog("weekModal", { fallbackFocus: "#weekButton" });
  const open = () => {
    openWeek();
    ready = drawImage();
    ready.catch(() => {});
  };
  $("#weekTeaser").addEventListener("click", open);
  $("#weekButton").addEventListener("click", open);
  $("#weekShare").addEventListener("click", share);
}
