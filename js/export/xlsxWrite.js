// xlsxWrite.js
// Escreve um ficheiro .xlsx (um zip com XML, sem compressão) sem bibliotecas.
// Puro e síncrono: no iPhone a partilha tem de sair logo a seguir ao toque.
// sheets: [{ name, head: [texto], rows: [[texto|número|null|{ date: "YYYY-MM-DD" }]] }]

const utf8 = s => new TextEncoder().encode(s);
// Os caracteres de controlo não são válidos em XML e estragavam o ficheiro inteiro.
const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = bytes => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files) {
  const parts = [], index = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = utf8(name), data = utf8(text), crc = crc32(data);
    const header = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(sig === 0x04034b50 ? 30 : 46)), o = extra ? 2 : 0;
      v.setUint32(0, sig, true);
      if (extra) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true); v.setUint16(6 + o, 0x0800, true); // nomes em UTF-8
      v.setUint16(12 + o, 0x21, true); // 1 de janeiro de 1980
      v.setUint32(14 + o, crc, true); v.setUint32(18 + o, data.length, true); v.setUint32(22 + o, data.length, true);
      v.setUint16(26 + o, n.length, true);
      if (extra) v.setUint32(42, at, true);
      return new Uint8Array(v.buffer);
    };
    index.push(header(0x02014b50, true), n);
    parts.push(header(0x04034b50, false), n, data);
    at += 30 + n.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, index.reduce((s, x) => s + x.length, 0), true); end.setUint32(16, at, true);
  const all = [...parts, ...index, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

const column = i => (i < 26 ? "" : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const serial = date => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5);
const STYLE = { head: 1, date: 2 };

function cell(v, ref, head) {
  if (v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v))) return "";
  if (typeof v === "number") return `<c r="${ref}"><v>${v}</v></c>`;
  if (v.date) return `<c r="${ref}" s="${STYLE.date}"><v>${serial(v.date)}</v></c>`;
  return `<c r="${ref}"${head ? ` s="${STYLE.head}"` : ""} t="inlineStr"><is><t xml:space="preserve">${esc(String(v).slice(0, 32000))}</t></is></c>`;
}

const shown = v => (v?.date ? 11 : String(v ?? "").length + 2);
function sheetXml({ head, rows }) {
  const all = [head, ...rows], last = `${column(head.length - 1)}${all.length}`;
  const widths = head.map((h, i) => Math.min(48, Math.max(8, ...all.slice(0, 200).map(r => shown(r[i])))));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${all.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, `${column(x)}${y + 1}`, y === 0)).join("")}</row>`).join("")}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
}

const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PACK = "http://schemas.openxmlformats.org/package/2006", MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

export function writeXlsx(sheets) {
  const names = [];
  for (const s of sheets) {
    const base = String(s.name).replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Folha";
    let name = base;
    for (let n = 2; names.some(x => x.toLowerCase() === name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
    names.push(name);
  }
  const ids = names.map((_, i) => i + 1);
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${ids.map(i => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${HEAD}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${HEAD}<Relationships xmlns="${PACK}/relationships">${ids.map(i => `<Relationship Id="rId${i}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}<Relationship Id="rId${ids.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
