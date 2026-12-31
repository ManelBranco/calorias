import test from "node:test";
import assert from "node:assert/strict";
import { planWeeks, planState, previewPlan, pickDays, clashes, adapt, betterTime, easyPace, tempoPace, plannedRuns, adaptedRuns, startingPoint, sessionsFor } from "../js/run/runPlan.js";
import { normalizePlan, normalizeRun, planToRow, rowToPlan, runToRow, rowToRun, activePlan, normalizeGymDays } from "../js/run/runModel.js";
import { addDays } from "../js/utils.js";

const MON = "2027-01-04";
const plan = o => normalizePlan({ id: "p1", goalKm: 10, targetMin: null, nowKm: 5, nowMin: 40, perWeek: 3, startDate: MON, createdAt: "2027-01-04T08:00:00Z", ...o });
let seq = 0;
const run = o => { seq += 1; const km = o.km ?? 3; return normalizeRun({ id: `r${seq}`, planId: "p1", date: MON, km, secs: Math.round(km * 480), createdAt: new Date(Date.UTC(2027, 0, 1, 0, 0, seq)).toISOString(), ...o }); };
// Faz todas as corridas marcadas até uma data.
function follow(p, until, change = r => r) {
  const runs = [];
  for (let d = p.startDate; d <= until; d = addDays(d, 1)) {
    for (const s of plannedRuns(planState(p, runs, d), d).filter(x => x.date === d)) {
      const r = change({ planId: p.id, date: d, km: s.km }, s);
      if (r) runs.push(run(r));
    }
  }
  return runs;
}

test("plano: exemplos conhecidos", () => {
  assert.equal(previewPlan(plan()).weeks, 11);
  assert.equal(previewPlan(plan({ goalKm: 5, targetMin: 35 })).weeks, 15);
  assert.equal(previewPlan(plan({ goalKm: 21.1 })).weeks, 22);
  assert.equal(previewPlan(plan({ goalKm: 5 })).reached, true);
  assert.equal(previewPlan(plan({ goalKm: 5, targetMin: 45 })).reached, true);
});

test("plano: nunca passa 10% da mais longa e acaba no objetivo", () => {
  for (const goalKm of [3, 5, 7.25, 10, 15, 21.1, 42.2]) for (const nowKm of [1, 2, 3, 4.7, 8, 12]) for (const targetMin of [null, goalKm * 7, goalKm * 5.5]) for (const perWeek of [2, 3, 4]) {
    const p = plan({ goalKm, nowKm, nowMin: nowKm * 8, targetMin, perWeek });
    if (previewPlan(p).reached) continue;
    const { weeks } = planWeeks(p);
    let longest = Math.max(nowKm, 0);
    for (const w of weeks) for (const s of w.sessions) {
      assert.ok(s.km <= longest * 1.1 + 1e-9, `${goalKm}/${nowKm}/${targetMin}: ${s.km} depois de ${longest}`);
      longest = Math.max(longest, s.km);
    }
    assert.equal(weeks.filter(w => w.goal).length, 1);
    assert.equal(weeks.at(-1).long, goalKm);
  }
});

test("dias: sem pernas na véspera nem no dia, com um dia de pernas", () => {
  for (let i = 0; i < 7; i++) for (const count of [2, 3, 4]) {
    const gym = [..."nnnnnnn"].map((x, j) => (j === i ? "l" : x)).join("");
    assert.equal(clashes(gym, pickDays(gym, count).map(d => addDays(MON, d))), false);
  }
});

test("seguir o plano todo chega ao objetivo no número de semanas previsto", () => {
  const p = plan();
  const runs = follow(p, "2027-06-01");
  const s = planState(p, runs, "2027-06-01");
  assert.equal(s.weeks.length, 11);
  assert.equal(s.finish.reached, true);
  assert.equal(s.next, null);
  assert.deepEqual(plannedRuns(s, "2027-06-01"), []);
});

test("começar a meio da semana: só cabem as corridas que faltam, com a longa", () => {
  const s = planState(plan({ startDate: "2027-01-07" }), [], "2027-01-07"); // quinta
  assert.equal(s.week.sessions.length, 2);
  assert.equal(s.week.sessions.at(-1).kind, "long");
  assert.ok(s.week.sessions.every(x => x.date >= "2027-01-07"));
  assert.equal(s.weeks.length, 11);
  const sunday = planState(plan({ startDate: "2027-01-10" }), [], "2027-01-10");
  assert.deepEqual(sunday.week.sessions.map(x => x.kind), ["long"]);
});

test("plano com início no futuro mostra a primeira semana", () => {
  const s = planState(plan(), [], "2026-12-31");
  assert.equal(s.at, 0);
  assert.equal(s.next.kind, "easy");
  assert.equal(s.share, 0);
});

test("longa falhada repete a semana; uma corrida curta não a substitui", () => {
  const p = plan();
  const s = planState(p, [run({ km: 3 }), run({ km: 1, date: "2027-01-09" })], "2027-01-11");
  assert.equal(s.at, 1);
  assert.equal(s.week.long, 5);
  assert.equal(s.week.repeated, true);
  assert.equal(s.weeks.length, 12);
});

test("Difícil repete uma vez só, e apagar a corrida desfaz", () => {
  const p = plan();
  const hard = follow(p, "2027-01-17", r => ({ ...r, effort: "hard" }));
  assert.equal(planState(p, hard, "2027-01-11").week.long, 5);
  assert.equal(planState(p, hard, "2027-01-18").week.long, 5.5);
  assert.equal(planState(p, hard.map(r => ({ ...r, effort: "right" })), "2027-01-11").week.long, 5.5);
  assert.equal(planState(p, [], "2027-01-04").weeks.length, 11);
});

test("parar 30 dias recomeça em 3 km e volta a subir devagar", () => {
  const p = plan();
  const runs = follow(p, "2027-01-24");
  const s = planState(p, runs, "2027-03-01");
  assert.equal(s.week.long, 3);
  assert.ok(s.weeks[s.at + 1].long <= 3.3);
});

test("uma corrida maior não faz o plano subir mais depressa", () => {
  const p = plan();
  const runs = follow(p, "2027-01-10", (r, s) => ({ ...r, km: s.kind === "long" ? 8 : r.km }));
  assert.equal(planState(p, runs, "2027-01-11").week.long, 5.5);
});

test("chegar ao objetivo mais cedo acaba o plano; com tempo, o tempo conta", () => {
  assert.equal(planState(plan(), [run({ km: 10 })], MON).finish.reached, true);
  const timed = plan({ goalKm: 5, targetMin: 35 });
  assert.equal(planState(timed, [run({ km: 5, secs: 2280 })], MON).finish, null);
  assert.equal(planState(timed, [run({ km: 5, secs: 2090 })], MON).finish.reached, true);
});

test("longa falhada ao sábado passa para domingo; hoje já corrida não aparece outra vez", () => {
  const p = plan();
  const days = planState(p, [], MON).week.sessions.map(s => s.date);
  const s = planState(p, days.slice(0, 2).map(date => run({ date })), "2027-01-10");
  if (days[2] < "2027-01-10") assert.equal(s.next.moved, true);
  assert.equal(s.next.kind, "long");
  assert.equal(s.next.date, "2027-01-10");
});

test("caminhada não conta como corrida, nem no ritmo", () => {
  const p = plan();
  const walk = run({ walk: true, km: 10, secs: 4000 });
  const s = planState(p, [walk], MON);
  assert.equal(s.finish, null);
  assert.equal(s.week.sessions.filter(x => x.run).length, 0);
  assert.equal(betterTime(p, [walk, walk]), null);
});

test("dor: caminhar até passar; dor de burro não muda nada", () => {
  const next = { kind: "tempo", km: 5, date: MON };
  assert.equal(adapt(next, [run({ pain: "stitch" })]).kind, "tempo");
  assert.equal(adapt(next, [run({ pain: "sore" })]).kind, "easy");
  assert.equal(adapt(next, [run({ pain: "bit" })]).km, 4);
  assert.equal(adapt(next, [run({ pain: "pain" })]).kind, "walk");
  assert.equal(adapt(next, [run({ pain: "pain" }), run({ walk: true, pain: "bit", date: "2027-01-05" })]).kind, "walk");
  assert.equal(adapt(next, [run({ pain: "pain" }), run({ walk: true, date: "2027-01-05" })]).kind, "tempo");
  assert.equal(adapt(next, [], "pain").kind, "walk");
});

test("com dor, nenhuma lista de corridas marcadas manda correr a seguir", () => {
  const p = plan();
  for (const day of [MON, "2027-01-05", "2027-01-09"]) {
    const hurt = [run({ pain: "pain" })];
    assert.equal(adaptedRuns(planState(p, hurt, day), hurt, day)[0].kind, "walk");
  }
  const bit = [run({ pain: "bit" })];
  const s = planState(p, bit, "2027-01-05");
  assert.ok(adaptedRuns(s, bit, "2027-01-05")[0].km < plannedRuns(s, "2027-01-05")[0].km);
});

test("corrida a ritmo só com 3 km ou mais", () => {
  for (const long of [1, 1.3, 2.9]) assert.ok(sessionsFor({ long }, 5, 3, true).every(s => s.kind !== "tempo"));
  assert.equal(sessionsFor({ long: 5 }, 5, 3, true)[1].kind, "tempo");
});

test("Difícil só avisa que repete quando repete mesmo", () => {
  const p = plan();
  const hard = follow(p, "2027-01-10", r => ({ ...r, effort: "hard" }));
  assert.equal(planState(p, [], MON).week.hardRepeats, true);
  assert.equal(planState(p, hard, "2027-01-11").week.hardRepeats, false);
  assert.equal(planWeeks(p).weeks[3].hardRepeats, false);
});

test("longa encurtada por dor fica feita, mas a semana repete-se", () => {
  const p = plan();
  const d = planState(p, [], MON).week.sessions.map(s => s.date);
  const runs = [run({ date: d[0] }), run({ date: d[1], pain: "bit" }), run({ date: d[2], km: 4 })];
  const s = planState(p, runs, d[2]);
  assert.equal(s.week.sessions.filter(x => x.run).length, 3);
  assert.equal(s.weeks[1].long, 5);
});

test("ritmos novos não mudam as semanas", () => {
  const p = plan({ goalKm: 5, targetMin: 35 });
  const fast = { ...p, paceMin: 37 };
  assert.equal(planWeeks(fast).weeks.length, planWeeks(p).weeks.length);
  assert.ok(easyPace(fast) < easyPace(p));
  assert.ok(tempoPace(p) < easyPace(p) && tempoPace(p) >= 420);
  assert.equal(betterTime(p, [run({ km: 5, secs: 2250 })]), null);
  assert.equal(betterTime(p, [run({ km: 5, secs: 2100 }), run({ km: 5, secs: 2220 })]), 37);
});

test("dois planos seguidos: cada um só vê as suas corridas", () => {
  const first = plan();
  const runs = follow(first, "2027-06-01");
  const second = plan({ id: "p2", goalKm: 15, nowKm: 10, nowMin: 80, startDate: "2027-03-22", createdAt: "2027-03-22T08:00:00Z" });
  assert.equal(activePlan([{ ...first, status: "done" }, second]).id, "p2");
  assert.equal(activePlan([first, second]).id, "p2");
  const s = planState(second, runs, "2027-03-22");
  assert.equal(s.week.long, 10);
  assert.equal(s.finish, null);
  assert.equal(startingPoint(runs, "2027-03-22").km, 10);
});

test("plano novo no dia em que já correu: a primeira corrida é depois", () => {
  const second = plan({ id: "p2", startDate: "2027-01-07" });
  const s = planState(second, [run({ date: "2027-01-07", km: 10 })], "2027-01-07");
  assert.ok(s.week.sessions.every(x => x.date > "2027-01-07"));
});

test("a data prevista é a mesma que o plano mostra, com dias de ginásio", () => {
  const p = plan();
  assert.equal(previewPlan(p, "nnnnngl").endDate, planState(p, [], MON, "nnnnngl").endDate);
});

test("semana do objetivo só tem corridas curtas antes", () => {
  assert.deepEqual(sessionsFor({ long: 10, goal: true }, 10, 4, false).map(s => s.km), [3, 3, 10]);
});

test("modelo: ida e volta à base de dados e limites", () => {
  const p = plan({ targetMin: 60.5, paceMin: 39 });
  assert.deepEqual(rowToPlan(planToRow(p, "u")), p);
  const r = run({ km: 4.236, hr: 150.4, pain: "stitch" });
  assert.equal(r.km, 4.24);
  assert.equal(r.hr, 150);
  assert.deepEqual(rowToRun(runToRow(r, "u")), r);
  assert.equal(normalizeRun({ id: "x", date: MON, km: 5, secs: 300 }), null);
  assert.equal(normalizeRun({ id: "x", date: "2027-02-31", km: 5, secs: 2400 }), null);
  assert.equal(plan({ goalKm: 43 }), null);
  assert.equal(plan({ perWeek: 5 }), null);
  assert.equal(normalizeGymDays("ngl"), "nnnnnnn");
});
