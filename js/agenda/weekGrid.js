// weekGrid.js
// Calendários de avaliação em grelha: os dias de cada semana em cima, uma faixa por
// ano ("1º ano"), a época à direita e a legenda das siglas no fim. Puro, testável.

const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const YEAR_RE = /^\s*(\d)\s*[ºª°o.]+\s*ano\b/i;
const SKIP_RE = /^(feriado|interrupcao|ferias|pausa)/;
const EPOCHS = [
  ["continua", /continua|periodica/, ""],
  ["normal", /exame normal|epoca normal/, "exame normal"],
  ["recurso", /recurso/, "recurso"],
  ["especial", /especial/, "época especial"],
];

// Siglas -> nome curto. A legenda do ficheiro só muda uma sigla que diga outra coisa.
const CODES = {
  "p.e.": "Prova escrita", "t.p.": "Teste prático", "t.l.": "Trabalho laboratorial", "p.o.": "Prova oral",
  "a.o.": "Apresentação oral", "proj.": "Projeto", "rel.": "Relatório", "trab.": "Trabalho",
  "enun.": "Enunciado", "ent.": "Entrega", "prot.": "Protótipo", "port.": "Portfólio",
};
const CODE_RE = /(?<![\p{L}.])(P\.\s?E|T\.\s?P|T\.\s?L|P\.\s?O|A\.\s?O|TP|TL|PE|Projeto|Proj|Enunc|Enun|Ent|Rel|Trab|Prot|Port)(?![\p{L}])\.?\s*/gu;
const keyOf = code => {
  const c = code.replace(/[\s.]/g, "").toLowerCase();
  if (c.length === 2) return `${c[0]}.${c[1]}.`;
  return `${{ projeto: "proj", enunc: "enun" }[c] ?? c}.`;
};

function readLegend(sheets) {
  const names = { ...CODES };
  const own = new Set();
  for (const { rows } of sheets) for (const row of rows) for (const cell of row) {
    const m = cell && !cell.copy && /^([A-Z][\w.]{1,5}\.)\s*-\s*(.{3,30})$/.exec(cell.text);
    if (!m || !(m[1].toLowerCase() in CODES) || own.has(m[1]) || m[2].includes("/")) continue;
    own.add(m[1]);
    names[m[1].toLowerCase()] = m[2];
    // "Entrega de trabalho" -> "Entrega": o mesmo nome por extenso não acrescenta nada.
    const short = CODES[m[1].toLowerCase()];
    if (plain(m[2]).startsWith(plain(short))) names[m[1].toLowerCase()] = short;
  }
  return names;
}

const CLASS_RE = /(\d\s*ª\s*)?\baula\s*(tp|pl|p|t)?\b/iu;
const CLASS_NAMES = { tp: "aula teórico-prática", pl: "aula prática laboratorial", p: "aula prática", t: "aula teórica", "": "aula" };

// "FA | AulaP | TL1.1" -> { title, startTime, notes }
export function readSlot(text, names = CODES) {
  let rest = text;
  let startTime = null;
  const time = /(?<!\d)([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)(?!\d)/i.exec(rest);
  if (time) {
    startTime = `${time[1].padStart(2, "0")}:${time[2]}`;
    rest = rest.replace(time[0], " | ");
  }
  // "Aula de campo" não é uma avaliação na aula: só conta com uma sigla ao lado.
  const inClass = rest.search(CODE_RE) >= 0 ? CLASS_RE.exec(rest) : null;
  if (inClass) rest = rest.replace(inClass[0], " | ");
  rest = rest.replace(/[\s|]+/g, " ").trim();
  const first = rest.search(CODE_RE);
  const subject = (first > 0 ? rest.slice(0, first) : first < 0 ? rest : "").trim();
  const what = first < 0 ? "" : rest.slice(first)
    .replace(CODE_RE, (_, code) => `${names[keyOf(code)]} `)
    .replace(/\s*\+\s*/g, " + ").replace(/\s+/g, " ").replace(/ \)/g, ")").trim();
  const nth = inClass?.[1] ? `${inClass[1].replace(/\s/g, "")} ` : "";
  return {
    title: [subject, what].filter(Boolean).join(" · "), startTime,
    where: inClass ? `Na ${nth}${CLASS_NAMES[(inClass[2] ?? "").toLowerCase()]}` : "",
  };
}

// Devolve null se a folha não for uma grelha destas.
export function findGridDates(sheets) {
  const names = readLegend(sheets);
  const found = new Map();
  for (const { rows } of sheets) {
    let days = null;
    let year = null;
    for (const row of rows) {
      const dates = row.flatMap((c, col) => (c?.date && c.copy !== "col" ? [[col, c.date]] : []));
      if (dates.length >= 3) { days = new Map(dates); year = null; continue; }
      const label = row.find(Boolean);
      const band = label && label === row[0] ? YEAR_RE.exec(label.text) : null;
      // Fora das faixas dos anos (dias da semana, legenda) não há datas.
      year = band ? `${band[1]}.º ano` : null;
      if (!days || !year) continue;
      const last = Math.max(...days.keys());
      const side = row.slice(last + 1).find(c => c && EPOCHS.some(e => e[1].test(plain(c.text))));
      const [epoch, , epochName] = EPOCHS.find(e => side && e[1].test(plain(side.text))) ?? EPOCHS[0];
      for (const [col, date] of days) {
        const cell = row[col];
        if (!cell || cell.copy) continue;
        for (const line of cell.lines ?? [cell.text]) {
          if (SKIP_RE.test(plain(line))) continue;
          const slot = readSlot(line, names);
          if (!slot.title) continue;
          const title = epochName ? `${slot.title} (${epochName})` : slot.title;
          const key = `${date}|${year}|${title}|${slot.startTime}`;
          if (!found.has(key)) {
            found.set(key, {
              title: title.slice(0, 200), date, startTime: slot.startTime, endTime: null, year, epoch,
              notes: [slot.where, `No ficheiro: ${line}`].filter(Boolean).join("\n"),
            });
          }
        }
      }
    }
  }
  if (!found.size) return null;
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
}
