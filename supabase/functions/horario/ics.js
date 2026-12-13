/**
 * Parser mínimo de iCalendar (VEVENT) sem dependências; corre em Node e Deno.
 * Só aceita datas em UTC (`YYYYMMDDTHHMMSSZ`); eventos com outras formas são descartados.
 *
 * @param {string} text conteúdo do ficheiro .ics (aceita \r\n e \n)
 * @returns {Array<{uid: string, title: string, start: string, end: string|null,
 *   location: string, type: "aula"|"exame"|"avaliacao"|"por_inscrever"|"outro"}>}
 *   eventos ordenados por `start` (ISO UTC).
 */
export function parseIcs(text) {
  if (typeof text !== "string" || !text) return [];
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const unescape = (s) => s.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
  const toIso = (v) => {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(v || "");
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };
  const events = [];
  let props = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { props = {}; continue; }
    if (line === "END:VEVENT") {
      if (props) {
        const ev = build(props);
        if (ev) events.push(ev);
      }
      props = null;
      continue;
    }
    if (!props) continue;
    const i = line.indexOf(":");
    if (i < 1) continue;
    const name = line.slice(0, i).split(";")[0].toUpperCase();
    if (!(name in props)) props[name] = line.slice(i + 1);
  }
  function build(p) {
    const start = toIso(p.DTSTART);
    if (!start) return null;
    const summary = unescape(p.SUMMARY || "").trim();
    const description = unescape(p.DESCRIPTION || "");
    const kind = /Tipo de evento:\s*(Aula|Exame|Outra avalia[çc][ãa]o)/i.exec(description);
    let type = "outro";
    if (summary.startsWith("Avaliação por inscrever")) type = "por_inscrever";
    else if (kind) {
      const k = kind[1].toLowerCase();
      type = k === "aula" ? "aula" : k === "exame" ? "exame" : "avaliacao";
    } else if (summary.startsWith("Aula")) type = "aula";
    const parts = summary.split(" - ");
    return {
      uid: p.UID || "",
      title: (parts.length > 1 ? parts[1] : summary).trim(),
      start,
      end: toIso(p.DTEND),
      location: unescape(p.LOCATION || "").trim(),
      type,
    };
  }
  return events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}
