// moneyCharts.js
// Gráficos do separador Dinheiro (Chart.js global). Segue o skill dataviz:
// uma só escala, marcas finas, texto nas cores de texto, estado com ícone + etiqueta,
// legenda com 2+ séries, tooltip e vista em tabela para leitores de ecrã.
// As cores vêm das variáveis CSS (--viz-*), por isso acompanham o tema.

import { el, eur, monthLabel } from "./moneyFormat.js";
import { icon as makeIcon } from "../icons.js";
import { locale, t } from "../i18n.js";

// Pequeno triângulo de aviso desenhado no canvas (o ícone ao lado de "acima do orçamento").
function warnMark(ctx, x, y, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + 5, y - 5);
  ctx.lineTo(x + 10, y + 4);
  ctx.lineTo(x, y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

let charts = [];      // instâncias vivas (destruídas antes de redesenhar)
let last = null;      // último pedido, para redesenhar quando o tema muda
let watching = false;

const compact = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" });
const compactBig = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 1 });
const tickEur = v => (Math.abs(v) >= 10000 ? compactBig : compact).format(v);
const monthShort = new Intl.DateTimeFormat(locale, { month: "short" });

function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = name => css.getPropertyValue(name).trim();
  return {
    in: v("--viz-1"), out: v("--viz-2"), warn: v("--viz-warn"),
    text: v("--text"), muted: v("--muted"), grid: v("--viz-grid"), axis: v("--viz-axis"),
    surface: v("--surface"),
  };
}

export function destroyMoneyCharts() {
  charts.forEach(c => c.destroy());
  charts = [];
}

function visible() {
  return document.querySelector("#moneyView")?.classList.contains("active");
}

// ---------- Peças comuns ----------

function card(title, caption) {
  const box = el("article", "card money-chart");
  box.append(el("h3", "money-chart-title", title), el("p", "money-chart-caption", caption));
  return box;
}

function empty(text) {
  return el("p", "money-chart-empty", text);
}

function table(key, headers, rows) {
  const details = el("details", "money-chart-table");
  details.dataset.key = `table-${key}`;
  details.append(el("summary", "", "Ver como tabela"));
  const t = el("table");
  const head = el("tr");
  headers.forEach(h => { const th = el("th", "", h); th.scope = "col"; head.append(th); });
  const thead = el("thead");
  thead.append(head);
  t.append(thead);
  const body = el("tbody");
  rows.forEach(r => {
    const tr = el("tr");
    r.forEach(cell => tr.append(cell instanceof Node ? cell : el("td", "", String(cell))));
    body.append(tr);
  });
  t.append(body);
  details.append(t);
  return details;
}

function canvasBox(height, label) {
  const wrap = el("div", "money-chart-box");
  wrap.style.height = `${height}px`;
  const canvas = el("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", label);
  wrap.append(canvas);
  return { wrap, canvas };
}

function baseOptions(p) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    font: { family: getComputedStyle(document.body).fontFamily },
    plugins: {
      tooltip: {
        backgroundColor: p.surface, titleColor: p.text, bodyColor: p.text,
        borderColor: p.axis, borderWidth: 1, padding: 10, boxPadding: 4,
      },
    },
  };
}

function make(canvas, config) {
  const chart = new window.Chart(canvas.getContext("2d"), config);
  charts.push(chart);
  return chart;
}

// ---------- 1. Para onde foi o dinheiro ----------

const ROW = 58;

function categoryChart(data, p) {
  const rows = data.categories;
  const box = card("Para onde foi o dinheiro", "Quanto gastaste em cada tipo de despesa. Toca numa barra para ver só esses movimentos.");
  if (rows.every(r => r.amount <= 0)) { box.append(empty("Ainda não há despesas neste mês.")); return box; }

  const selected = rows.some(r => r.category === data.selected) ? data.selected : null;
  const summary = t("Gastos por categoria: {0}.", rows.map(r => `${t(r.label)} ${eur(r.amount)}${r.limit !== null ? ` ${t("de {0}", eur(r.limit))}` : ""}${r.over ? t(", acima do orçamento") : ""}`).join("; "));
  if (selected) {
    const clear = el("button", "text-button money-chart-clear", "Mostrar tudo");
    clear.type = "button";
    clear.dataset.key = "chart-clear";
    clear.addEventListener("click", () => data.onSelect?.(null));
    box.append(clear);
  }
  const { wrap, canvas } = canvasBox(rows.length * ROW + 8, summary);
  box.append(wrap);
  const chips = el("div", "money-chips");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Ver só uma categoria");
  rows.filter(r => r.amount > 0).forEach(r => {
    const b = el("button", "money-chip", r.label);
    b.prepend(makeIcon(r.icon));
    b.type = "button";
    b.dataset.key = `chip-${r.category}`;
    b.setAttribute("aria-pressed", String(r.category === selected));
    b.addEventListener("click", () => data.onSelect?.(r.category === selected ? null : r.category));
    chips.append(b);
  });
  box.append(chips);

  const colorOf = r => (r.over ? p.warn : p.out) + (selected && r.category !== selected ? "66" : "");
  const max = Math.max(1, ...rows.map(r => Math.max(r.amount, r.limit ?? 0)));

  const labels = {
    id: "moneyBarLabels",
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales: { x, y }, width } = chart;
      ctx.save();
      ctx.textBaseline = "middle";
      rows.forEach((r, i) => {
        const cy = y.getPixelForValue(i);
        if (r.limit !== null) {   // marca vertical fina do limite
          const lx = x.getPixelForValue(r.limit);
          ctx.strokeStyle = p.muted; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(lx, cy - 13); ctx.lineTo(lx, cy + 13); ctx.stroke();
        }
        ctx.font = "700 13px " + getComputedStyle(document.body).fontFamily;
        ctx.fillStyle = p.text;
        const text = eur(r.amount);
        const bx = x.getPixelForValue(Math.max(r.amount, 0));
        const tx = Math.min(bx + 6, width - ctx.measureText(text).width - 2);
        ctx.textAlign = "left";
        ctx.fillText(text, Math.max(tx, chartArea.left), cy - 1);
        if (r.limit !== null) {
          ctx.font = "600 11px " + getComputedStyle(document.body).fontFamily;
          ctx.fillStyle = r.over ? p.text : p.muted;
          ctx.textAlign = "left";
          const full = r.over ? `de ${eur(r.limit)} · acima do orçamento` : `de ${eur(r.limit)}`;
          const x0 = chartArea.left + 2 + (r.over ? 14 : 0);
          const fits = x0 + ctx.measureText(full).width <= width - 2;
          if (r.over) warnMark(ctx, chartArea.left + 2, cy + 16, p.warn);
          ctx.fillStyle = r.over ? p.text : p.muted;
          ctx.fillText(fits ? full : "acima do orçamento", x0, cy + 20);
        }
      });
      ctx.restore();
    },
  };

  const mctx = document.createElement("canvas").getContext("2d");
  mctx.font = "700 13px " + getComputedStyle(document.body).fontFamily;
  const padRight = Math.min(130, Math.ceil(Math.max(...rows.map(r => mctx.measureText(eur(r.amount)).width))) + 14);
  const opts = baseOptions(p);
  make(canvas, {
    type: "bar",
    plugins: [labels],
    data: {
      labels: rows.map(r => r.label),
      datasets: [{
        label: "Gasto", data: rows.map(r => r.amount),
        backgroundColor: rows.map(colorOf), borderRadius: 4, borderSkipped: "start",
        barThickness: 14,
      }],
    },
    options: {
      ...opts,
      indexAxis: "y",
      interaction: { mode: "nearest", axis: "y", intersect: false },
      layout: { padding: { right: padRight } },
      onClick: (_e, els) => { if (els.length) data.onSelect?.(rows[els[0].index].category === selected ? null : rows[els[0].index].category); },
      onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; },
      plugins: {
        ...opts.plugins,
        legend: { display: false },
        tooltip: {
          ...opts.plugins.tooltip,
          callbacks: {
            title: items => t(rows[items[0].dataIndex].label),
            label: item => {
              const r = rows[item.dataIndex];
              return r.limit === null ? t("Gasto: {0}", eur(r.amount)) : t("Gasto: {0} de {1}", eur(r.amount), eur(r.limit));
            },
            afterLabel: item => (rows[item.dataIndex].over ? "Acima do orçamento" : ""),
          },
        },
      },
      scales: {
        x: { display: false, min: 0, max: max * 1.02 },
        y: { grid: { display: false }, border: { color: p.axis }, ticks: { color: p.text, font: { size: 12 }, padding: 6 } },
      },
    },
  });

  const tableRows = rows.map(r => {
    return [r.label, eur(r.amount), r.limit === null ? "—" : eur(r.limit), r.over ? "acima do orçamento" : r.limit === null ? "—" : "dentro do orçamento"];
  });
  box.append(table("cat", ["Categoria", "Gasto", "Orçamento", "Estado"], tableRows));
  return box;
}

// ---------- 2. Ritmo do mês ----------

function paceChart(data, p) {
  const { pace } = data;
  const box = card("Ritmo do mês", "Compara o que já gastaste com o gasto certinho que o teu orçamento permite até hoje.");
  const spentSoFar = pace.cumulative.length ? pace.cumulative[pace.cumulative.length - 1] : 0;
  if (data.isFuture || pace.cumulative.length === 0 || (spentSoFar === 0 && pace.ideal === null)) {
    box.append(empty(data.isFuture ? "Este mês ainda não começou." : "Ainda não há despesas neste mês."));
    return box;
  }
  let phrase;
  if (pace.diff === null) phrase = "Define um orçamento para veres a linha do ritmo ideal.";
  else if (pace.diff === 0) phrase = "Estás exatamente no ritmo do orçamento.";
  else phrase = pace.diff > 0 ? `Vais ${eur(pace.diff)} acima do ritmo` : `Vais ${eur(-pace.diff)} abaixo do ritmo`;
  const status = el("p", `money-chart-status${pace.diff > 0 ? " warn" : ""}`, phrase);
  if (pace.diff > 0) status.prepend(makeIcon("triangle-alert"));
  box.append(status);

  const n = pace.days.length;
  const days = pace.cumulative.length;
  const summary = `Gasto acumulado do mês: ${eur(spentSoFar)} até ao dia ${days}. ${phrase}.`;
  const { wrap, canvas } = canvasBox(210, summary);
  box.append(wrap);

  const series = [{
    label: "O que gastaste", data: pace.cumulative, borderColor: p.out, backgroundColor: p.out + "1a",
    borderWidth: 2, fill: true, tension: 0, borderJoinStyle: "round", borderCapStyle: "round",
    pointRadius: pace.cumulative.map((_, i) => (i === days - 1 ? 4 : 0)), pointHoverRadius: 5,
    pointBackgroundColor: p.out, pointBorderColor: p.surface, pointBorderWidth: 2,
  }];
  if (pace.ideal) {
    series.push({
      label: "Ritmo do orçamento", data: pace.ideal, borderColor: p.muted, borderWidth: 1.5,
      borderDash: [6, 4], pointRadius: 0, pointHoverRadius: 0, fill: false,
    });
  }
  const opts = baseOptions(p);
  make(canvas, {
    type: "line",
    data: { labels: pace.days, datasets: series },
    options: {
      ...opts,
      interaction: { mode: "index", intersect: false },
      plugins: {
        ...opts.plugins,
        legend: { display: series.length > 1, position: "bottom", labels: { color: p.muted, boxWidth: 18, boxHeight: 2, font: { size: 12 } } },
        tooltip: {
          ...opts.plugins.tooltip,
          callbacks: { title: items => t("Dia {0}", items[0].label), label: item => `${item.dataset.label}: ${eur(item.parsed.y)}` },
        },
      },
      scales: {
        x: { grid: { display: false }, border: { color: p.axis }, ticks: { color: p.muted, maxTicksLimit: 6, maxRotation: 0 } },
        y: { beginAtZero: true, grid: { color: p.grid }, border: { display: false }, ticks: { color: p.muted, maxTicksLimit: 5, callback: tickEur } },
      },
    },
  });

  const rows = pace.days.map((d, i) => [`Dia ${d}`, i < days ? eur(pace.cumulative[i]) : "—", pace.ideal ? eur(pace.ideal[i]) : "—"]);
  box.append(table("pace", ["Dia", "Gasto acumulado", "Ritmo do orçamento"], rows.slice(0, n)));
  return box;
}

// ---------- 3. Últimos 6 meses ----------

function monthsChart(data, p) {
  const months = data.months;
  const box = card("Últimos 6 meses", "O que entrou e o que saiu em cada mês. Se a barra de Saiu for maior, gastaste mais do que recebeste.");
  if (months.every(m => m.income === 0 && m.expense === 0)) {
    box.append(empty("Ainda não há movimentos nestes meses."));
    return box;
  }
  const label = ym => { const [y, m] = ym.split("-").map(Number); return monthShort.format(new Date(y, m - 1, 1)).replace(".", ""); };
  const summary = t("Entrou e saiu por mês: {0}.", months.map(m => t("{0}, entrou {1}, saiu {2}", monthLabel(m.ym), eur(m.income), eur(m.expense))).join("; "));
  const { wrap, canvas } = canvasBox(230, summary);
  box.append(wrap);
  const opts = baseOptions(p);
  const bar = (name, key, color) => ({
    label: name, data: months.map(m => m[key]), backgroundColor: color,
    borderRadius: 4, borderSkipped: "start", maxBarThickness: 18,
  });
  make(canvas, {
    type: "bar",
    data: { labels: months.map(m => label(m.ym)), datasets: [bar("Entrou", "income", p.in), bar("Saiu", "expense", p.out)] },
    options: {
      ...opts,
      interaction: { mode: "index", intersect: false },
      plugins: {
        ...opts.plugins,
        legend: { position: "bottom", labels: { color: p.muted, usePointStyle: true, pointStyle: "rectRounded", boxWidth: 10, boxHeight: 10, font: { size: 12 } } },
        tooltip: {
          ...opts.plugins.tooltip,
          callbacks: { title: items => monthLabel(months[items[0].dataIndex].ym), label: item => `${item.dataset.label}: ${eur(item.parsed.y)}` },
        },
      },
      scales: {
        x: { grid: { display: false }, border: { color: p.axis }, ticks: { color: p.muted } },
        y: { beginAtZero: true, grid: { color: p.grid }, border: { display: false }, ticks: { color: p.muted, maxTicksLimit: 5, callback: tickEur } },
      },
    },
  });
  box.append(table("months", ["Mês", "Entrou", "Saiu"], months.map(m => [monthLabel(m.ym), eur(m.income), eur(m.expense)])));
  return box;
}

// ---------- Entrada ----------

function safe(build, title, data, p) {
  try {
    return build(data, p);
  } catch {
    const box = card(title, "Não foi possível desenhar este gráfico.");
    box.append(empty("Tenta voltar a abrir o separador."));
    return box;
  }
}

function draw(container, data) {
  const openKeys = [...container.querySelectorAll("details[open]")].map(d => d.dataset.key);
  const focusKey = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  destroyMoneyCharts();
  if (!window.Chart) { container.replaceChildren(); return; }
  const p = palette();
  const hasAny = data.categories.length > 0 || data.summary.income > 0 || data.months.some(m => m.income > 0 || m.expense > 0);
  if (!hasAny) {
    const box = card("Gráficos do mês", "Aqui vais ver para onde foi o dinheiro.");
    box.append(empty("Ainda não há movimentos neste mês."));
    container.replaceChildren(box);
    return;
  }
  container.replaceChildren(
    safe(categoryChart, "Para onde foi o dinheiro", data, p),
    safe(paceChart, "Ritmo do mês", data, p),
    safe(monthsChart, "Últimos 6 meses", data, p),
  );
  container.querySelectorAll("details").forEach(d => { if (openKeys.includes(d.dataset.key)) d.open = true; });
  if (focusKey) container.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

function watchTheme() {
  if (watching) return;
  watching = true;
  new MutationObserver(() => {
    if (last && visible()) draw(last.container, last.data);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

export function renderMoneyCharts(container, data) {
  last = { container, data };
  watchTheme();
  if (!visible()) { destroyMoneyCharts(); container.replaceChildren(); return; }
  draw(container, data);
}
