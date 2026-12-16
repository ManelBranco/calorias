/**
 * Leitor de iCalendar (VEVENT) sem dependências; corre em Node e Deno.
 * Aceita UTC (`...Z`), hora com TZID, hora flutuante (usa X-WR-TIMEZONE ou Europe/Lisbon)
 * e dias inteiros (`VALUE=DATE`). Expande RRULE (DAILY, WEEKLY+BYDAY, MONTHLY, YEARLY;
 * INTERVAL, COUNT, UNTIL), EXDATE e RECURRENCE-ID. Outras regras são ignoradas.
 *
 * @param {string} text conteúdo do ficheiro .ics (aceita \r\n e \n)
 * @param {{now?: Date}} [opts] `now` define a janela das repetições: now-60d a now+365d
 * @returns {Array<{uid: string, title: string, start: string, end: string|null,
 *   location: string, type: "aula"|"exame"|"avaliacao"|"por_inscrever"|"outro",
 *   allDay: boolean}>} ordenados por `start`, no máximo 5000. Dias inteiros usam "YYYY-MM-DD".
 */
const DEFAULT_TZ = "Europe/Lisbon";
const MAX_EVENTS = 5000;
const MAX_STEPS = 20000;
const DAY = 86400000;
const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

const fmtCache = new Map();
function formatter(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric",
    });
    fmtCache.set(tz, f);
  }
  return f;
}
/** Fuso válido ou Europe/Lisbon se desconhecido. */
function safeTz(tz) {
  if (!tz) return DEFAULT_TZ;
  try { formatter(tz); return tz; } catch { return DEFAULT_TZ; }
}
/** Desvio (ms) da zona no instante `utcMs`, medido com Intl (independe do TZ da máquina). */
function offsetAt(tz, utcMs) {
  const o = {};
  for (const p of formatter(tz).formatToParts(new Date(utcMs))) o[p.type] = +p.value;
  return mk(o.year, o.month, o.day, o.hour, o.minute, o.second) - Math.floor(utcMs / 1000) * 1000;
}
function mk(y, mo, d, h = 0, mi = 0, s = 0) {
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  t.setUTCHours(h, mi, s, 0);
  return t.getTime();
}
/** Hora de parede (como "UTC falso") na zona → instante UTC real. */
function wallToUtc(wallMs, tz) {
  let utc = wallMs - offsetAt(tz, wallMs);
  utc = wallMs - offsetAt(tz, utc);
  return utc;
}
const iso = (ms) => (Number.isFinite(ms) && Math.abs(ms) < 8.64e15 ? new Date(ms).toISOString() : null);
const dateStr = (ms) => new Date(ms).toISOString().slice(0, 10);

export function parseIcs(text, { now = new Date() } = {}) {
  if (typeof text !== "string" || !text) return [];
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const unescape = (s) => s.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
  const winStart = now.getTime() - 60 * DAY;
  const winEnd = now.getTime() + 365 * DAY;

  const raw = [];
  let calTz = null;
  let props = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { props = {}; continue; }
    if (line === "END:VEVENT") { if (props) raw.push(props); props = null; continue; }
    const i = line.indexOf(":");
    if (i < 1) continue;
    const [nameRaw, ...paramParts] = line.slice(0, i).split(";");
    const name = nameRaw.toUpperCase();
    const value = line.slice(i + 1);
    if (!props) { if (name === "X-WR-TIMEZONE") calTz = value.trim(); continue; }
    const params = {};
    for (const q of paramParts) {
      const e = q.indexOf("=");
      if (e > 0) params[q.slice(0, e).toUpperCase()] = q.slice(e + 1).replace(/^"|"$/g, "");
    }
    (props[name] ||= []).push({ value, params });
  }
  const first = (p, n) => p[n]?.[0]?.value;
  const defaultTz = safeTz(calTz);

  /** Interpreta um valor de data/hora → {wall, tz, allDay, utc} ou null. */
  function parseDt(value, params) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec((value || "").trim());
    if (!m) return null;
    const wall = mk(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    if (Number.isNaN(wall)) return null;
    if (m[4] === undefined) return { wall, tz: "UTC", allDay: true, utc: wall };
    if (m[7]) return { wall, tz: "UTC", allDay: false, utc: wall };
    const tz = safeTz(params.TZID || calTz || DEFAULT_TZ);
    return { wall, tz, allDay: false, utc: wallToUtc(wall, tz) };
  }
  const dt = (p, n) => (p[n] ? parseDt(p[n][0].value, p[n][0].params) : null);

  function describe(p) {
    const summary = unescape(first(p, "SUMMARY") || "").trim();
    const description = unescape(first(p, "DESCRIPTION") || "");
    const kind = /Tipo de evento:\s*(Aula|Exame|Outra avalia[çc][ãa]o)/i.exec(description);
    let type = "outro";
    if (summary.startsWith("Avaliação por inscrever")) type = "por_inscrever";
    else if (kind) {
      const k = kind[1].toLowerCase();
      type = k === "aula" ? "aula" : k === "exame" ? "exame" : "avaliacao";
    } else if (summary.startsWith("Aula")) type = "aula";
    const parts = summary.split(" - ");
    return {
      uid: first(p, "UID") || "",
      title: (parts.length > 1 ? parts[1] : summary).trim(),
      location: unescape(first(p, "LOCATION") || "").trim(),
      type,
    };
  }
  const outOf = (d) => (d.allDay ? dateStr(d.utc) : iso(d.utc));

  const parseRule = (s) => {
    const r = {};
    for (const part of s.split(";")) {
      const e = part.indexOf("=");
      if (e > 0) r[part.slice(0, e).toUpperCase()] = part.slice(e + 1);
    }
    return r;
  };

  // Instâncias substituídas por RECURRENCE-ID: "uid|instante UTC"
  const overridden = new Set();
  for (const p of raw) {
    const rid = dt(p, "RECURRENCE-ID");
    if (rid) overridden.add(`${first(p, "UID") || ""}|${rid.utc}`);
  }

  const events = [];
  for (const p of raw) {
    const status = (first(p, "STATUS") || "").trim().toUpperCase();
    if (status === "CANCELLED") continue;
    const start = dt(p, "DTSTART");
    if (!start || iso(start.utc) === null) continue;
    const endD = dt(p, "DTEND");
    const base = describe(p);
    const rruleText = first(p, "RRULE");
    const isOverride = !!p["RECURRENCE-ID"];

    if (!rruleText || isOverride) {
      events.push({
        ...base, start: outOf(start), end: endD ? outOf(endD) : null, allDay: start.allDay,
      });
      continue;
    }

    const rule = parseRule(rruleText);
    const durWall = endD ? endD.wall - start.wall : null;
    const durUtc = endD ? endD.utc - start.utc : null;
    const excluded = new Set();
    for (const x of p.EXDATE || []) {
      for (const v of x.value.split(",")) {
        const d = parseDt(v, x.params);
        if (d) excluded.add(d.utc);
      }
    }
    const interval = Math.max(1, parseInt(rule.INTERVAL, 10) || 1);
    const count = parseInt(rule.COUNT, 10) > 0 ? parseInt(rule.COUNT, 10) : Infinity;
    const until = rule.UNTIL ? parseDt(rule.UNTIL, {}) : null;
    const sd = new Date(start.wall);
    const sy = sd.getUTCFullYear(), sm = sd.getUTCMonth(), sday = sd.getUTCDate();
    const timeOfDay = start.wall - Math.floor(start.wall / DAY) * DAY;
    const days = rule.FREQ === "WEEKLY"
      ? (rule.BYDAY ? rule.BYDAY.split(",").map((d) => DOW[d.slice(-2).toUpperCase()]).filter((n) => n !== undefined) : [sd.getUTCDay()])
          .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
      : null;
    const freqs = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

    /** Candidatos (hora de parede) do período n. */
    const candidates = (n) => {
      switch (rule.FREQ) {
        case "DAILY": return [start.wall + n * interval * DAY];
        case "WEEKLY": {
          const monday = Math.floor(start.wall / DAY) * DAY - ((sd.getUTCDay() + 6) % 7) * DAY;
          return days.map((d) => monday + (n * interval * 7 + ((d + 6) % 7)) * DAY + timeOfDay);
        }
        case "MONTHLY": {
          const total = sm + n * interval;
          const y = sy + Math.floor(total / 12), mo = ((total % 12) + 12) % 12;
          const w = mk(y, mo + 1, sday, 0, 0, 0);
          return new Date(w).getUTCMonth() === mo ? [w + timeOfDay] : [];
        }
        default: {
          const y = sy + n * interval;
          const w = mk(y, sm + 1, sday, 0, 0, 0);
          return new Date(w).getUTCMonth() === sm ? [w + timeOfDay] : [];
        }
      }
    };

    if (!freqs.includes(rule.FREQ)) {
      events.push({ ...base, start: outOf(start), end: endD ? outOf(endD) : null, allDay: start.allDay });
      continue;
    }

    let emitted = 0;
    let done = false;
    for (let n = 0; n < MAX_STEPS && !done; n++) {
      for (const wall of candidates(n)) {
        if (wall < start.wall) continue;
        const utc = start.allDay ? wall : wallToUtc(wall, start.tz);
        if (until && utc > until.utc) { done = true; break; }
        if (utc > winEnd) { done = true; break; }
        if (emitted >= count) { done = true; break; }
        emitted++;
        if (utc < winStart || excluded.has(utc) || overridden.has(`${base.uid}|${utc}`)) continue;
        const inst = { wall, utc, allDay: start.allDay };
        let end = null;
        if (endD) {
          end = start.allDay ? dateStr(wall + durWall) : iso(utc + durUtc);
        }
        events.push({ ...base, uid: `${base.uid}#${outOf(inst)}`, start: outOf(inst), end, allDay: start.allDay });
        if (events.length >= MAX_EVENTS * 2) done = true;
      }
    }
  }
  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return events.slice(0, MAX_EVENTS);
}
