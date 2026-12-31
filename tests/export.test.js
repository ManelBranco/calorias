import test from "node:test";
import assert from "node:assert/strict";
import { writeXlsx } from "../js/export/xlsxWrite.js";
import { exportSheets } from "../js/export/exportData.js";
import { exportCharts } from "../js/export/exportCharts.js";
import { readXlsx } from "../js/agenda/xlsx.js";
import { buildDemoState, normalizeDemo } from "../js/admin/demoData.js";

const labels = {
  today: "2027-01-07", meals: { breakfast: "Pequeno-almoço", lunch: "Almoço", dinner: "Jantar", snacks: "Snacks" },
  activities: { moderate: { label: "Moderadamente ativo" }, light: { label: "a" }, very: { label: "b" }, sedentary: { label: "c" }, athlete: { label: "d" } },
  goals: { maintain: { label: "Manter peso" }, cutting: { label: "e" }, bulking: { label: "f" } },
};

test("exportar: o ficheiro lê-se de volta com texto, números e datas", async () => {
  const bytes = writeXlsx([
    { name: "Notas: a/b", head: ["Data", "Texto", "Valor"], rows: [[{ date: "2027-01-04" }, "=1+1 <b> & \"ç€😀\" \u0007", 62.5], [null, "", 0]] },
    { name: "notas  a b", head: ["X"], rows: [] }, { name: "Notas  a b", head: ["X"], rows: [["fim"]] },
  ]);
  const [a, b, c] = await readXlsx(bytes.buffer);
  assert.equal(a.name, "Notas  a b");
  assert.equal(new Set([a.name, b.name, c.name].map(n => n.toLowerCase())).size, 3, "nomes de folhas repetidos estragam o ficheiro");
  assert.equal(a.rows[1][0].date, "2027-01-04");
  assert.equal(a.rows[1][1].text, "=1+1 <b> & \"ç€😀\"");
  assert.equal(a.rows[1][2].text, "62.5");
  assert.equal(a.rows[2][2].text, "0");
});

const full = () => {
  const s = buildDemoState(normalizeDemo({}), "2027-01-07");
  s.agenda.settings.areas = [{ id: "body", name: null, paused: false, goals: ["Correr 5 km"] }];
  return { ...s, car: { cars: [{ id: "c", make: "Marca", model: "Modelo", year: 2010, fuel: "gasolina", color: null, plate: "AA-00-AA", initialKm: 1000 }],
    refuels: [{ id: "r", carId: "c", date: "2027-01-02", time: "10:00", odometer: 1500, liters: 30, total: 51, fullTank: true, station: "Posto" }],
    expenses: [{ id: "e", carId: "c", date: "2027-01-03", category: "seguro", amount: 200, odometer: null, notes: null }] },
  weightHistory: [{ date: "2027-01-01", weight: 70.5 }] };
};

test("exportar: todas as secções da demonstração, sem perder linhas", async () => {
  const state = full();
  const sheets = exportSheets(state, labels), by = n => sheets.find(s => s.name === n) ?? { rows: [] };
  for (const s of sheets) for (const r of s.rows) {
    assert.equal(r.length, s.head.length, s.name);
    for (const v of r) assert.ok(v == null || typeof v === "number" ? !Number.isNaN(v) : typeof v === "string" ? !/undefined|null|NaN/.test(v) : /^\d{4}-\d\d-\d\d$/.test(v.date), `${s.name}: ${JSON.stringify(r)}`);
  }
  assert.equal(by("Diário").rows.length, state.items.length);
  assert.equal(by("Ginásio").rows.length, state.gym.logs.flatMap(l => l.list.flatMap(e => e.sets)).length);
  assert.equal(by("Abastecimentos").rows.length, state.car.refuels.length);
  assert.equal(by("Dinheiro").rows.length, state.money.transactions.length);
  assert.equal(by("Corridas").rows.length, state.run.runs.length);
  const read = await readXlsx(writeXlsx(sheets).buffer);
  assert.deepEqual(read.map(s => s.name), [...sheets.map(s => s.name), "Dados dos gráficos"]);
  assert.equal(by("Abastecimentos").rows[0][6], 1.7);
  assert.deepEqual(by("Áreas").rows, [["Corpo", "Não", "Correr 5 km"]]);
});

test("exportar: sem dados sai só o perfil, e o link do horário nunca vai", () => {
  const state = buildDemoState(normalizeDemo({}), "2027-01-07");
  Object.assign(state, { items: [], water: [], steps: [], habits: [], habitChecks: [], streakDays: [], weightHistory: [], run: { plans: [], runs: [] }, car: { cars: [], refuels: [], expenses: [] }, money: { transactions: [], budgets: [], goals: [] }, gym: { ...state.gym, workouts: [], logs: [], measures: [] } });
  state.agenda = { ...state.agenda, entries: [], lists: [], listItems: [], settings: { ...state.agenda.settings, areas: [] } };
  assert.deepEqual(exportSheets(state, labels).map(s => s.name), ["Perfil"]);
  state.agenda.timetable = { events: [{ title: "Aula", start: "2027-01-05T09:00:00", end: "2027-01-05T10:00:00", location: "Sala 1", url: "https://segredo.example" }] };
  assert.doesNotMatch(JSON.stringify(exportSheets(state, labels)), /segredo/);
  assert.equal(exportSheets(state, labels).at(-1).rows[0][1], "09:00");
});

test("exportar: gráficos só com dados, com as contas certas", () => {
  const state = full(), empty = { ...state, items: [], water: [], steps: [], weightHistory: [], gym: { ...state.gym, logs: [] }, run: { plans: [], runs: [] }, money: { transactions: [], budgets: [], goals: [] }, car: { cars: [], refuels: [], expenses: [] } };
  assert.deepEqual(exportCharts(empty, "2027-01-07"), []);
  state.weightHistory = [{ date: "2027-01-03", weight: 71 }, { date: "2027-01-01", weight: 72 }];
  const charts = exportCharts(state, "2027-01-07"), by = n => charts.find(c => c.title.startsWith(n));
  assert.deepEqual(by("Peso").points, [[{ date: "2027-01-01" }, 72], [{ date: "2027-01-03" }, 71]]);
  const day = by("Calorias").points.at(-1);
  assert.equal(day[0].date, "2027-01-07");
  assert.equal(day[1], state.items.filter(i => i.date === "2027-01-07").reduce((s, i) => s + i.calories, 0));
  assert.ok(charts.filter(c => c.title.startsWith("Força")).length >= 2);
  assert.ok(by("Despesas por mês").points.at(-1)[1] >= 251, "conta também o carro");
  for (const c of charts) for (const p of c.points) assert.ok(p.length === 2 && (p[1] === null || Number.isFinite(p[1])), c.title);
  assert.deepEqual(exportCharts({ ...empty, weightHistory: [{ date: "2027-01-01", weight: 70 }] }, "2027-01-07"), [], "um só ponto não faz uma linha");
});
