// runCharts.js
// Gráficos da Corrida (Chart.js global): a longa de cada semana e o ritmo.
// As cores vêm das variáveis CSS (--viz-*), por isso acompanham o tema.

import { el } from "../money/moneyFormat.js";
import { t } from "../i18n.js";
import { km, clock, shortDate } from "./runFormat.js";
import { targetPace } from "./runPlan.js";

const charts = {};
const PACE_RUNS = 20;

function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = name => css.getPropertyValue(name).trim();
  return { run: v("--viz-2"), plan: v("--viz-1"), text: v("--text"), muted: v("--muted"), grid: v("--viz-grid"), axis: v("--viz-axis"), surface: v("--surface") };
}

function options(p, label, title) {
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    font: { family: getComputedStyle(document.body).fontFamily },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: p.surface, titleColor: p.text, bodyColor: p.text, borderColor: p.axis, borderWidth: 1, padding: 10, displayColors: false,
        callbacks: { label, ...(title ? { title } : {}) },
      },
    },
  };
}

function draw(name, canvas, label, config) {
  charts[name]?.destroy();
  charts[name] = null;
  canvas.setAttribute("aria-label", label);
  if (window.Chart) charts[name] = new window.Chart(canvas.getContext("2d"), config);
}

const weekNote = w => (w.goal ? t("objetivo") : w.light ? t("semana leve") : w.repeated ? t("repetida") : "");
const total = w => w.sessions.reduce((sum, s) => sum + (s.run?.km ?? s.km), 0);

export function drawLongChart(canvas, tableBody, { weeks }) {
  const p = palette();
  const values = weeks.map(w => (w.past || w.sessions.at(-1).run ? Math.round((w.sessions.at(-1).run?.km ?? 0) * 100) / 100 : w.long));
  const isDone = w => !!w.sessions.at(-1).run;
  const goalLabel = {
    id: "goalLabel",
    afterDatasetsDraw(chart) {
      const bar = chart.getDatasetMeta(0).data.at(-1);
      if (!bar) return;
      const { ctx } = chart;
      ctx.save();
      ctx.fillStyle = p.text;
      ctx.font = `600 12px ${getComputedStyle(document.body).fontFamily}`;
      ctx.textAlign = "right";
      ctx.fillText(`${km(values.at(-1))} km`, chart.chartArea.right, bar.y - 6);
      ctx.restore();
    },
  };
  draw("long", canvas, t("Corrida longa de cada semana, até {0} km.", km(weeks.at(-1).long)), {
    type: "bar",
    plugins: [goalLabel],
    data: {
      labels: weeks.map((_, i) => String(i + 1)),
      datasets: [{ data: values, backgroundColor: weeks.map(w => (isDone(w) ? p.run : p.plan)), borderRadius: 5, maxBarThickness: 28, categoryPercentage: 0.92, barPercentage: 0.86 }],
    },
    options: {
      ...options(p, c => {
        const w = weeks[c.dataIndex];
        const note = weekNote(w);
        return w.past && !isDone(w) ? t("sem corrida longa") : `${km(c.raw)} km${note ? `, ${note}` : ""}`;
      }, items => t("Semana {0}", items[0].label)),
      layout: { padding: { top: 18 } },
      scales: {
        x: { grid: { display: false }, border: { color: p.axis }, title: { display: true, text: t("Semana"), color: p.muted }, ticks: { color: p.muted, maxRotation: 0, autoSkipPadding: 8 } },
        y: { beginAtZero: true, border: { display: false }, grid: { color: p.grid }, ticks: { color: p.muted, maxTicksLimit: 5, callback: v => `${km(v)} km` } },
      },
    },
  });
  tableBody.replaceChildren(...weeks.map((w, i) => {
    const tr = el("tr");
    const note = weekNote(w);
    tr.append(el("td", "", note ? `${i + 1} (${note})` : String(i + 1)), el("td", "", w.past && !isDone(w) ? "—" : `${km(values[i])} km`), el("td", "", `${km(w.past ? w.sessions.reduce((s, x) => s + (x.run?.km ?? 0), 0) : total(w))} km`));
    return tr;
  }));
}

export function drawPaceChart(canvas, tableBody, { runs, plan }) {
  const p = palette();
  const last = runs.slice(-PACE_RUNS);
  const pace = last.map(r => r.secs / r.km);
  const target = plan ? targetPace(plan) : null;
  const datasets = [{ data: pace, borderColor: p.run, backgroundColor: p.run, borderWidth: 2.5, pointRadius: 4, pointHoverRadius: 6, tension: 0.25 }];
  if (target) datasets.push({ data: pace.map(() => target), borderColor: p.plan, borderDash: [6, 4], borderWidth: 2, pointRadius: 0, pointHoverRadius: 0 });
  const lo = Math.min(...pace, target ?? Infinity);
  const hi = Math.max(...pace, target ?? 0);
  const step = [15, 30, 60, 120, 300].find(s => (hi - lo) / s <= 5) ?? 600;
  draw("pace", canvas, t("Ritmo das últimas {0} corridas, de {1} a {2} por quilómetro.", last.length, clock(pace[0]), clock(pace.at(-1))), {
    type: "line",
    data: { labels: last.map(r => shortDate(r.date)), datasets },
    options: {
      ...options(p, c => (c.datasetIndex ? t("Objetivo: {0} por km", clock(c.raw)) : t("{0} por km, {1} km", clock(c.raw), km(last[c.dataIndex].km)))),
      interaction: { mode: "index", intersect: false },
      scales: {
        x: { grid: { display: false }, border: { color: p.axis }, ticks: { color: p.muted, maxRotation: 0, autoSkipPadding: 14 } },
        // Mais acima é mais rápido.
        y: { reverse: true, min: Math.floor((lo - 5) / step) * step, max: Math.ceil((hi + 5) / step) * step, border: { display: false }, grid: { color: p.grid }, ticks: { color: p.muted, stepSize: step, callback: v => clock(v) } },
      },
    },
  });
  tableBody.replaceChildren(...last.map(r => {
    const tr = el("tr");
    tr.append(el("td", "", shortDate(r.date)), el("td", "", `${km(r.km)} km`), el("td", "", clock(r.secs / r.km)));
    return tr;
  }).reverse());
}
