// Cálculo do plano de sono (sem DOM). Horas em tempo local do dispositivo.
import { addDays, toLocalDateString } from "../utils.js";

const TIPOS = new Set(["aula", "exame", "avaliacao"]);
const MS_MIN = 60000;

const hhmm = (d) =>
  String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");

export function computeSleepPlan({ now, events, settings }) {
  const { sleepMinutes, prepMinutes, freeDayBedtime } = settings;
  // A noite muda às 04:00: antes disso ainda conta como o dia anterior
  const noite = toLocalDateString(new Date(now.getTime() - 4 * 60 * MS_MIN));
  const targetDate = addDays(noite, 1);

  let first = null;
  let firstStart = null;
  for (const e of events || []) {
    if (!TIPOS.has(e.type)) continue;
    const s = new Date(e.start);
    if (isNaN(s) || toLocalDateString(s) !== targetDate) continue;
    if (!first || s < firstStart) { first = e; firstStart = s; }
  }

  let bedtime;
  let wake;
  if (first) {
    wake = new Date(firstStart.getTime() - prepMinutes * MS_MIN);
    bedtime = new Date(wake.getTime() - sleepMinutes * MS_MIN);
  } else if (!freeDayBedtime) {
    return { status: "needs_free_day_bedtime", targetDate, firstEvent: null, bedtime: null, wake: null, bedtimePassed: false };
  } else {
    const [h, m] = freeDayBedtime.split(":").map(Number);
    // Antes das 12:00 conta como depois da meia-noite (dia alvo)
    const dia = h < 12 ? targetDate : noite;
    const [y, mo, d] = dia.split("-").map(Number);
    bedtime = new Date(y, mo - 1, d, h, m);
    wake = new Date(bedtime.getTime() + sleepMinutes * MS_MIN);
  }

  return {
    status: "ok",
    targetDate,
    firstEvent: first ? { title: first.title, start: first.start } : null,
    bedtime: hhmm(bedtime),
    wake: hhmm(wake),
    bedtimePassed: now.getTime() >= bedtime.getTime(),
  };
}
