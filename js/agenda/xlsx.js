// xlsx.js
// Lê um ficheiro .xlsx (um zip com XML) sem bibliotecas: só texto, datas e horas.
// Puro, testável com node --test. Devolve [{ name, rows: [[célula|null]] }],
// com célula = { text, lines?, date?, time?, copy? } (copy: veio de uma célula unida).

const MAX_XML = 40 * 1024 * 1024;
const MAX_ROWS = 2000;
const MAX_COLS = 60;

async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_XML) { await reader.cancel(); throw new Error("too_large"); }
    parts.push(value);
  }
  return new Blob(parts).arrayBuffer();
}

async function unzip(buffer) {
  const view = new DataView(buffer);
  let end = view.byteLength - 22;
  const stop = Math.max(0, end - 65535);
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) throw new Error("not_xlsx");
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("not_xlsx");
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.set(new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLen)), {
      method: view.getUint16(at + 10, true), bytes: new Uint8Array(buffer, start, view.getUint32(at + 20, true)),
    });
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async name => {
    const f = files.get(name);
    if (!f) return "";
    return new TextDecoder().decode(f.method === 0 ? f.bytes : await inflate(f.bytes));
  };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = s => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) => {
  if (e[0] !== "#") return ENTITIES[e] ?? all;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : "";
});
const attr = (tag, name) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag); return m ? unescapeXml(m[1]) : null; };
// Blocos <nome …>…</nome> ou <nome …/>, com ou sem prefixo.
const blocks = (xml, name) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g"))].map(m => ({ tag: m[1] ?? "", body: m[2] ?? "" }));
const textOf = xml => blocks(xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t").map(b => unescapeXml(b.body)).join("");

function dateStyles(xml) {
  const custom = new Map(blocks(xml, "numFmt").map(b => [Number(attr(b.tag, "numFmtId")), attr(b.tag, "formatCode") ?? ""]));
  const isDate = id => {
    if (custom.has(id)) return /[dmyhs]/i.test(custom.get(id).replace(/"[^"]*"|\\.|\[[^\]]*\]|General/gi, ""));
    return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
  };
  return blocks(blocks(xml, "cellXfs")[0]?.body ?? "", "xf").map(b => isDate(Number(attr(b.tag, "numFmtId"))));
}

const pad = n => String(n).padStart(2, "0");
// Número de série do Excel -> { date, time }. Abaixo de 1 é só uma hora.
function fromSerial(value, date1904) {
  if (!(value >= 0) || value > 80000) return {};
  let minutes = Math.round((value % 1) * 1440);
  let day = Math.floor(value);
  if (minutes === 1440) { minutes = 0; day += 1; }
  const out = {};
  if (minutes || day === 0) out.time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  if (day > 0) out.date = new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, (date1904 ? 1 : 30) + day)).toISOString().slice(0, 10);
  return out;
}

function position(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref ?? "");
  return m ? { col: [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, row: Number(m[2]) - 1 } : null;
}

function parseSheet(xml, { shared, dates, date1904 }) {
  const rows = [];
  const put = (row, col, cell) => { if (row < MAX_ROWS && col < MAX_COLS) (rows[row] ??= [])[col] = cell; };
  let r = -1;
  for (const row of blocks(blocks(xml, "sheetData")[0]?.body ?? "", "row")) {
    r = attr(row.tag, "r") ? Number(attr(row.tag, "r")) - 1 : r + 1;
    let c = -1;
    for (const b of blocks(row.body, "c")) {
      c = position(attr(b.tag, "r"))?.col ?? c + 1;
      const type = attr(b.tag, "t");
      const v = unescapeXml(blocks(b.body, "v")[0]?.body ?? "");
      let cell = null;
      if (type === "s") cell = { text: shared[Number(v)] ?? "" };
      else if (type === "inlineStr") cell = { text: textOf(b.body) };
      else if (type === "d") cell = { text: v, date: v.slice(0, 10) };
      else if (type !== "e" && type !== "b" && v !== "") {
        cell = { text: v };
        if (type !== "str" && dates[Number(attr(b.tag, "s") ?? 0)]) Object.assign(cell, fromSerial(Number(v), date1904));
      }
      // Várias avaliações na mesma célula vêm em linhas separadas.
      const lines = cell?.text.split(/\r\n|[\r\n]/).map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean) ?? [];
      if (lines.length > 1) cell.lines = lines;
      if (cell) cell.text = cell.text.replace(/\s+/g, " ").trim();
      if (cell?.text) put(r, c, cell);
    }
  }
  // Células unidas: o valor vale para todas.
  for (const m of blocks(xml, "mergeCell")) {
    const [a, z] = (attr(m.tag, "ref") ?? "").split(":").map(position);
    const from = a && rows[a.row]?.[a.col];
    if (!from || !z) continue;
    for (let row = a.row; row <= Math.min(z.row, MAX_ROWS - 1); row++) {
      for (let col = a.col; col <= Math.min(z.col, MAX_COLS - 1); col++) {
        if (row !== a.row || col !== a.col) put(row, col, { ...from, copy: col !== a.col ? "col" : "row" });
      }
    }
  }
  return Array.from(rows, row => Array.from(row ?? [], cell => cell ?? null));
}

export async function readXlsx(buffer) {
  let read;
  try { read = await unzip(buffer); } catch (err) { throw new Error(err.message === "too_large" ? "too_large" : "not_xlsx"); }
  const workbook = await read("xl/workbook.xml");
  if (!workbook) throw new Error("not_xlsx");
  const rels = new Map(blocks(await read("xl/_rels/workbook.xml.rels"), "Relationship").map(b => [attr(b.tag, "Id"), attr(b.tag, "Target") ?? ""]));
  const context = {
    shared: blocks(await read("xl/sharedStrings.xml"), "si").map(b => textOf(b.body)),
    dates: dateStyles(await read("xl/styles.xml")),
    date1904: /date1904="(1|true)"/.test(workbook),
  };
  const sheets = [];
  for (const s of blocks(workbook, "sheet")) {
    if (["hidden", "veryHidden"].includes(attr(s.tag, "state"))) continue;
    const target = rels.get(attr(s.tag, "r:id")) ?? "";
    const xml = await read(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    if (xml) sheets.push({ name: attr(s.tag, "name") ?? "", rows: parseSheet(xml, context) });
  }
  return sheets;
}
