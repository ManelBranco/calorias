// xlsxWrite.js
// Escreve um ficheiro .xlsx (um zip com XML, sem compressão) sem bibliotecas.
// Puro e síncrono: no iPhone a partilha tem de sair logo a seguir ao toque.
// sheets: [{ name, head: [texto], rows: [[texto|número|null|{ date: "YYYY-MM-DD" }]], charts? }]
// charts: [{ type: "line"|"bar", title, y, points: [[x, valor]] }]. Os números vão para uma folha própria,
// a última ("chartData" dá-lhe o nome), para os gráficos mudarem se alguém corrigir um valor no Excel.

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
function sheetXml({ head, rows, charts }) {
  const all = [head, ...rows], last = `${column(head.length - 1)}${all.length}`;
  if (charts) return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetData><row r="1">${cell(head[0], "A1", true)}</row></sheetData><drawing r:id="rId1"/></worksheet>`;
  const widths = head.map((h, i) => Math.min(48, Math.max(8, ...all.slice(0, 200).map(r => shown(r[i])))));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${all.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, `${column(x)}${y + 1}`, y === 0)).join("")}</row>`).join("")}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
}

const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PACK = "http://schemas.openxmlformats.org/package/2006", MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const BLUE = "257DE0", GREY = "5B6B82", GRID = "E3E8F0";
const ROWS = 17; // linhas que cada gráfico ocupa: um por baixo do outro, para se ler no telemóvel
const DRAW = "http://schemas.openxmlformats.org/drawingml/2006";
const fill = c => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
const font = (size, color, bold = 0) => `<a:defRPr sz="${size}" b="${bold}">${fill(color)}</a:defRPr>`;
const textStyle = `<c:txPr><a:bodyPr rot="0" vert="horz"/><a:lstStyle/><a:p><a:pPr>${font(900, GREY)}</a:pPr><a:endParaRPr lang="pt-PT"/></a:p></c:txPr>`;
const FLAGS = on => `<c:showLegendKey val="0"/><c:showVal val="${on}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;

// Numa linha interessa a mudança, por isso o eixo não começa em zero. Nas barras começa sempre.
function lineScale(values) {
  const lo = Math.min(...values), hi = Math.max(...values), pad = Math.max((hi - lo) * .2, hi * .01, .5);
  const step = [1, 2, 5, 10, 20, 50, 100].find(s => (hi - lo + 2 * pad) / s <= 6) ?? 200;
  return { min: Math.max(0, Math.floor((lo - pad) / step) * step), max: Math.ceil((hi + pad) / step) * step, step };
}

function chartXml({ type, title, y, points }, i, dataSheet) {
  const line = type === "line", dates = !!points[0][0].date, n = points.length, [cx, cy] = [column(i * 2), column(i * 2 + 1)];
  const ref = (c, from, to) => `<c:f>'${esc(dataSheet)}'!$${c}$${from}${to > from ? `:$${c}$${to}` : ""}</c:f>`;
  const pts = list => `<c:ptCount val="${n}"/>${list.map((v, k) => (v == null ? "" : `<c:pt idx="${k}"><c:v>${typeof v === "number" ? v : esc(v)}</c:v></c:pt>`)).join("")}`;
  const values = points.map(p => p[1]), scale = line ? lineScale(values) : null;
  const every = dates ? Math.max(1, Math.ceil((serial(points.at(-1)[0].date) - serial(points[0][0].date)) / 8)) : 0; // cabem umas 8 datas direitas
  const cat = dates ? `<c:numRef>${ref(cx, 2, n + 1)}<c:numCache><c:formatCode>d/m</c:formatCode>${pts(points.map(p => serial(p[0].date)))}</c:numCache></c:numRef>` : `<c:strRef>${ref(cx, 2, n + 1)}<c:strCache>${pts(points.map(p => p[0]))}</c:strCache></c:strRef>`;
  // Só o último ponto de uma linha leva número; as barras levam todas quando são poucas.
  const labels = line ? `<c:dLbls><c:dLbl><c:idx val="${n - 1}"/><c:spPr><a:noFill/></c:spPr>${textStyle}<c:dLblPos val="t"/>${FLAGS(1)}</c:dLbl>${FLAGS(0)}</c:dLbls>` : n <= 12 ? `<c:dLbls><c:spPr><a:noFill/></c:spPr>${textStyle}<c:dLblPos val="outEnd"/>${FLAGS(1)}</c:dLbls>` : "";
  const ser = `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef>${ref(cy, 1, 1)}<c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${esc(y)}</c:v></c:pt></c:strCache></c:strRef></c:tx>${line
    ? `<c:spPr><a:ln w="25400" cap="rnd">${fill(BLUE)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${fill(BLUE)}<a:ln w="9525">${fill("FFFFFF")}</a:ln></c:spPr></c:marker>` : `<c:spPr>${fill(BLUE)}</c:spPr><c:invertIfNegative val="0"/>`}${labels}<c:cat>${cat}</c:cat><c:val><c:numRef>${ref(cy, 2, n + 1)}<c:numCache><c:formatCode>General</c:formatCode>${pts(values)}</c:numCache></c:numRef></c:val>${line ? `<c:smooth val="0"/>` : ""}</c:ser>`;
  const [ax, ay] = [1000 + i * 2, 1001 + i * 2], ln = c => `<c:spPr><a:ln w="9525">${c ? fill(c) : "<a:noFill/>"}</a:ln></c:spPr>`;
  const xAxis = `<c:axId val="${ax}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="${dates ? "d/m" : "General"}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${ln(GRID)}${textStyle}<c:crossAx val="${ay}"/><c:crosses val="autoZero"/>`;
  const plot = `${line ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/>` : `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${n < 3 ? 400 : n < 5 ? 200 : 60}"/>`}<c:axId val="${ax}"/><c:axId val="${ay}"/></c:${line ? "line" : "bar"}Chart>`;
  return `${HEAD}<c:chartSpace xmlns:c="${DRAW}/chart" xmlns:a="${DRAW}/main" xmlns:r="${OFFICE}"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr>${font(1300, "14213A", 1)}</a:pPr><a:r><a:rPr lang="pt-PT" sz="1300" b="1">${fill("14213A")}</a:rPr><a:t>${esc(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}${dates
    ? `<c:dateAx>${xAxis}<c:auto val="1"/><c:lblOffset val="100"/><c:baseTimeUnit val="days"/><c:majorUnit val="${every}"/><c:majorTimeUnit val="days"/></c:dateAx>` : `<c:catAx>${xAxis}<c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="1"/></c:catAx>`}<c:valAx><c:axId val="${ay}"/><c:scaling><c:orientation val="minMax"/>${line ? `<c:max val="${scale.max}"/>` : ""}<c:min val="${line ? scale.min : 0}"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines>${ln(GRID)}</c:majorGridlines><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${ln()}${textStyle}<c:crossAx val="${ax}"/><c:crosses val="min"/><c:crossBetween val="between"/>${line ? `<c:majorUnit val="${scale.step}"/>` : ""}</c:valAx></c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${fill("FFFFFF")}<a:ln w="9525">${fill(GRID)}</a:ln></c:spPr></c:chartSpace>`;
}

const drawingXml = charts => `${HEAD}<xdr:wsDr xmlns:xdr="${DRAW}/spreadsheetDrawing" xmlns:a="${DRAW}/main">${charts.map((c, i) => `<xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${2 + i * ROWS}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${1 + (i + 1) * ROWS}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${esc(c.title)}" descr="${esc(c.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${DRAW}/chart"><c:chart xmlns:c="${DRAW}/chart" xmlns:r="${OFFICE}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join("")}</xdr:wsDr>`;

const rels = list => `${HEAD}<Relationships xmlns="${PACK}/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`).join("")}</Relationships>`;

// A folha com os números: duas colunas por gráfico, pela mesma ordem.
const chartSheet = ({ charts, chartData }) => ({
  name: chartData, head: charts.flatMap(c => [c.x, c.y]),
  rows: Array.from({ length: Math.max(...charts.map(c => c.points.length)) }, (_, r) => charts.flatMap(c => c.points[r] ?? [null, null])),
});

export function writeXlsx(given) {
  const at = given.findIndex(s => s.charts?.length), charts = given[at]?.charts ?? [];
  const sheets = charts.length ? [...given, chartSheet(given[at])] : given;
  const names = [];
  for (const s of sheets) {
    const base = String(s.name).replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Folha";
    let name = base;
    for (let n = 2; names.some(x => x.toLowerCase() === name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
    names.push(name);
  }
  const ids = names.map((_, i) => i + 1);
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${ids.map(i => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join("")}${charts.length ? `<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ""}${charts.map((_, i) => `<Override PartName="/xl/charts/chart${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${HEAD}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${HEAD}<Relationships xmlns="${PACK}/relationships">${ids.map(i => `<Relationship Id="rId${i}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}<Relationship Id="rId${ids.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
    ...(charts.length ? [
      [`xl/worksheets/_rels/sheet${at + 1}.xml.rels`, rels([["drawing", "../drawings/drawing1.xml"]])],
      ["xl/drawings/drawing1.xml", drawingXml(charts)],
      ["xl/drawings/_rels/drawing1.xml.rels", rels(charts.map((_, i) => ["chart", `../charts/chart${i + 1}.xml`]))],
      ...charts.map((c, i) => [`xl/charts/chart${i + 1}.xml`, chartXml(c, i, names.at(-1))]),
    ] : []),
  ]);
}
