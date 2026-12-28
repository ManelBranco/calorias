// excelDates.js
// Encontra datas (frequências, exames, entregas…) numa tabela, sem saber como ela
// está organizada: cada data é uma entrada; o título vem da mesma linha e do
// cabeçalho da coluna. Puro, testável com node --test.

import { addDays, toLocalDateString } from "../utils.js";
import { findGridDates } from "./weekGrid.js";

const TITLE_RE = /calendario|mapa|ano letivo/; // título da folha, não o tipo de avaliação
const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const EN_MONTHS = { feb: 1, apr: 3, may: 4, aug: 7, sep: 8, oct: 9, dec: 11 };
const KIND_RE = /freq|exame|exam|teste|test|recurso|epoca|normal|especial|melhoria|avalia|entrega|trabalho|projeto|apresenta|quiz|oral/;
const SUBJECT_RE = /unidade|disciplina|cadeira|curricular|materia|^uc$|^ucs$|titulo|evento|descri|subject|course/;
const GENERIC_RE = /^(data|datas|dia|date|dias|hora|horas|horario|inicio|fim|time)$/;
const WEEKDAY_RE = /^(2|3|4|5|6)\.?[aª]\b|^(seg|ter|qua|qui|sex|sab|dom)(unda|ca|rta|nta|ta|ado|ingo)?(-?\s?feira)?\.?$/;
const letters = s => (s.match(/\p{L}/gu) ?? []).length;
const pad = n => String(n).padStart(2, "0");

function makeDate(y, m, d, today) {
  const build = year => {
    const date = new Date(year, m, d);
    return date.getMonth() === m && date.getDate() === d ? toLocalDateString(date) : null;
  };
  if (y !== null) return y >= 2000 && y <= 2100 ? build(y) : null;
  // Sem ano: a próxima vez que o dia acontece, com uma folga para trás.
  const year = Number(today.slice(0, 4));
  const near = [year - 1, year, year + 1].map(build).filter(Boolean);
  return near.find(x => x >= addDays(today, -60)) ?? null;
}

function textDate(text, today) {
  let m = /\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (m) return makeDate(Number(m[1]), m[2] - 1, Number(m[3]), today);
  m = /(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d/])/.exec(text);
  if (m && (m[4] || m[2] === "/")) return makeDate(m[4] ? Number(m[4]) + (m[4].length === 2 ? 2000 : 0) : null, m[3] - 1, Number(m[1]), today);
  m = /\b(\d{1,2})\s*(?:de\s+|-|\/)?\s*([a-z]{3,})\.?(?:\s*(?:de\s+|-|\/)?\s*(20\d\d))?/.exec(plain(text));
  if (m) {
    const key = m[2].slice(0, 3);
    const month = MONTHS.includes(key) ? MONTHS.indexOf(key) : EN_MONTHS[key];
    if (month !== undefined && /^(jan(eiro|uary)?|fev(ereiro)?|feb(ruary)?|mar(co|ch)?|abr(il)?|apr(il)?|mai(o)?|may|jun(ho|e)?|jul(ho|y)?|ago(sto)?|aug(ust)?|set(embro)?|sep(tember)?|out(ubro)?|oct(ober)?|nov(embro|ember)?|dez(embro)?|dec(ember)?)$/.test(m[2])) {
      return makeDate(m[3] ? Number(m[3]) : null, month, Number(m[1]), today);
    }
  }
  return null;
}

function textTimes(text) {
  return [...text.matchAll(/(?<![\d:])([01]?\d|2[0-3])\s*(?::([0-5]\d)(?::\d\d)?|[hH]\s?([0-5]\d)?)(?![\d:])/g)].map(m => `${pad(m[1])}:${m[2] ?? m[3] ?? "00"}`);
}

function readCell(cell, today) {
  if (!cell) return null;
  const typed = !!(cell.date || cell.time);
  const date = cell.date ?? (typed ? null : textDate(cell.text, today));
  const times = cell.time ? [cell.time] : typed ? [] : textTimes(cell.text);
  return { ...cell, date: date && date >= "2000-01-01" && date <= "2100-12-31" ? date : null, times, label: !date && !times.length && letters(cell.text) >= 2 ? cell.text : "" };
}

export function findDates(sheets, today) {
  const grid = findGridDates(sheets);
  if (grid) return grid;
  const found = new Map();
  for (const { rows } of sheets) {
    // Por coluna: as linhas de cabeçalho por cima das datas, da mais antiga para a mais recente.
    const heads = [];
    const seenDate = [];
    let subjectCol = -1;
    for (const raw of rows) {
      const row = raw.map(c => readCell(c, today));
      if (!row.some(c => c?.date)) {
        const labels = row.filter(c => c?.label && !c.copy).length;
        row.forEach((c, col) => {
          if (!c?.label) return;
          const name = plain(c.label);
          // Uma linha de texto a seguir às datas só é cabeçalho novo se o parecer.
          if (seenDate[col]) {
            if (!(KIND_RE.test(name) || GENERIC_RE.test(name)) || labels < 2) return;
            heads[col] = [];
            seenDate[col] = false;
          }
          if (!TITLE_RE.test(name)) (heads[col] ??= []).push(c.label);
          if (SUBJECT_RE.test(name) && !KIND_RE.test(name)) subjectCol = col;
        });
        continue;
      }
      const dateCols = row.flatMap((c, col) => (c?.date && c.copy !== "col" ? [col] : []));
      const texts = row.flatMap((c, col) => (c?.label && c.copy !== "col" && !WEEKDAY_RE.test(plain(c.label)) ? [{ col, text: c.label }] : []));
      const longest = list => list.reduce((best, x) => (!best || letters(x.text) > letters(best.text) ? x : best), null);
      dateCols.forEach((col, i) => {
        const cell = row[col];
        seenDate[col] = true;
        const others = texts.filter(x => x.col !== col);
        const kindCell = others.find(x => x.col !== subjectCol && KIND_RE.test(plain(x.text)));
        const left = others.filter(x => x !== kindCell && x.col < col);
        // "12/01/2027 Exame de Cálculo" numa só célula também serve.
        const own = cell.text.replace(/[\d/.:-]+(?:h\d*)?/gi, " ").replace(/\s+/g, " ").trim();
        const subject = others.find(x => x.col === subjectCol)?.text
          ?? longest(left)?.text ?? longest(others.filter(x => x !== kindCell))?.text ?? kindCell?.text
          ?? (!cell.date || raw[col].date || letters(own) < 6 ? "" : own);
        if (!subject) return;
        const head = [...(heads[col] ?? [])].reverse().find(h => KIND_RE.test(plain(h)))
          ?? [...(heads[col] ?? [])].reverse().find(h => dateCols.length > 1 && !GENERIC_RE.test(plain(h)) && !plain(h).startsWith("data"));
        const kind = kindCell && kindCell.text !== subject ? kindCell.text : head;
        const base = subject.slice(0, 140);
        const title = kind && !plain(base).includes(plain(kind)) ? `${base} · ${kind.slice(0, 50)}` : base;
        // Horas: na própria célula, ou nas células até à data seguinte (só com uma data na linha, em qualquer lado).
        const until = dateCols[i + 1] ?? row.length;
        let times = cell.times;
        if (!times.length) times = row.slice(col + 1, until).flatMap(c => c?.times ?? []);
        if (!times.length && dateCols.length === 1) times = row.slice(0, col).flatMap(c => c?.times ?? []);
        const startTime = times[0] ?? null;
        const endTime = startTime && times[1] > startTime ? times[1] : null;
        const notes = dateCols.length > 1 ? "" : row.flatMap((c, x) => (c && c.copy !== "col" && !c.date && !c.times.length && ![subject, kind].includes(c.text) ? [{ col: x, text: c.text }] : [])).map(x => {
          const h = heads[x.col]?.at(-1);
          return h && plain(h) !== plain(x.text) ? `${h}: ${x.text}` : x.text;
        }).join("\n");
        const key = `${cell.date}|${plain(title)}|${startTime}`;
        if (!found.has(key)) found.set(key, { title, date: cell.date, startTime, endTime, notes });
      });
    }
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
}
