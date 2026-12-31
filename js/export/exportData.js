// exportData.js
// Transforma os dados do Prumo em folhas de Excel: uma por assunto, só as que têm dados.
// Puro (sem DOM nem estado), testável com node --test. Nunca leva o link do horário nem a foto do carro.

import { t, lang } from "../i18n.js";
import { EXPENSE_CATEGORIES as MONEY_OUT, INCOME_CATEGORIES as MONEY_IN } from "../money/moneyModel.js";
import { FUELS, EXPENSE_CATEGORIES as CAR_COSTS, pricePerLiter } from "../car/carModel.js";
import { defaultAreaName, areaOf } from "../today/areasModel.js";
import { exercise, GROUPS } from "../gym/gymData.js";
import { kind, recordOf, sided } from "../gym/gymModel.js";
import { DAY_SHORT } from "../run/runFormat.js";
import { exportCharts } from "./exportCharts.js";

const EFFORT = { easy: "Fácil", right: "Bem", hard: "Difícil" };
const PAIN = { none: "Nenhuma", stitch: "Dor de burro", sore: "Músculos doridos", bit: "Dor num sítio certo, pouco", pain: "Dor num sítio certo, muito" };
const BODY = { peito: "Peito", ombros: "Ombros", braco: "Braço", antebraco: "Antebraço", cintura: "Cintura", abdomen: "Abdómen", anca: "Anca", coxa: "Coxa", gemeo: "Gémeo" };
const PLAN = { active: "Ativo", done: "Concluído", stopped: "Parado" };

const day = date => (date ? { date } : null);
const yes = v => t(v ? "Sim" : "Não");
const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const nameOf = id => { const e = exercise(id); return lang === "pt" ? e.name : e.en; };
// Do mais recente para o mais antigo.
const recent = list => [...list].sort((a, b) => b.date.localeCompare(a.date) || String(b.time ?? b.startTime ?? "").localeCompare(String(a.time ?? a.startTime ?? "")));
const label = (list, id) => t(list.find(c => c.id === id)?.label ?? id);
// Nos hábitos o bit 0 é domingo; DAY_SHORT começa na segunda.
const habitDays = days => (days === 127 ? t("Todos os dias") : [1, 2, 3, 4, 5, 6, 0].filter(d => days & (1 << d)).map(d => DAY_SHORT[(d + 6) % 7]).join(", "));

export function exportSheets(state, { today, meals, activities, goals }) {
  const { profile: p, agenda, car, money, run, gym } = state;
  const area = (own, title) => { const id = areaOf(own, title); return id ? agenda.settings.areas?.find(a => a.id === id)?.name ?? t(defaultAreaName(id)) : null; };
  const listName = id => agenda.lists.find(l => l.id === id)?.name ?? null;
  const habitName = id => state.habits.find(h => h.id === id)?.name ?? null;
  const carName = id => { const c = car.cars.find(x => x.id === id); return c ? `${c.make} ${c.model}` : null; };
  const sheet = (name, head, rows) => ({ name: t(name), head: head.map(h => t(h)), rows });
  const lifts = [...new Set(gym.logs.flatMap(l => l.list.map(e => e.id)))];

  const all = [
    sheet("Diário", ["Data", "Refeição", "Alimento", "Quantidade (g)", "Calorias", "Proteína (g)", "Hidratos (g)", "Gordura (g)", "Preço (€)"],
      recent(state.items).map(i => [day(i.date), t(meals[i.meal]), i.name, i.quantity || null, round(i.calories), round(i.protein), round(i.carbs), round(i.fat), i.price ? round(i.price, 2) : null])),
    sheet("Água", ["Data", "Copos", "Copo (ml)", "Total (ml)"], recent(state.water).map(w => [day(w.date), w.glasses, w.ml, w.glasses * w.ml])),
    sheet("Passos", ["Data", "Passos"], recent(state.steps).map(d => [day(d.date), d.steps])),
    sheet("Peso", ["Data", "Peso (kg)"], recent(state.weightHistory).map(w => [day(w.date), w.weight])),
    sheet("Agenda", ["Data", "Início", "Fim", "Tipo", "Título", "Feito", "Área", "Notas"],
      recent(agenda.entries).map(e => [day(e.date), e.startTime, e.endTime, t(e.kind === "event" ? "Evento" : "Tarefa"), e.title, e.kind === "event" ? null : yes(e.done), area(e.area, e.title), e.notes])),
    sheet("Áreas", ["Área", "Em pausa", "Objetivo"], (agenda.settings.areas ?? []).flatMap(a => a.goals.map(g => [a.name ?? t(defaultAreaName(a.id)), yes(a.paused), g]))),
    sheet("Listas", ["Lista", "Tarefa", "Feito", "Data limite", "Hora"],
      agenda.lists.flatMap(l => agenda.listItems.filter(i => i.listId === l.id).sort((a, b) => a.position - b.position).map(i => [listName(l.id), i.text, yes(i.done), day(i.dueDate), i.dueTime]))),
    sheet("Hábitos", ["Hábito", "Dias", "Início", "Fim", "De", "Até", "Área"],
      state.habits.map(h => [h.name, habitDays(h.days), h.startTime, h.endTime, day(h.startDate), day(h.endDate), area(h.area, h.name)])),
    sheet("Hábitos feitos", ["Data", "Hábito", "Estado"],
      recent(state.habitChecks).filter(c => habitName(c.habitId)).map(c => [day(c.date), habitName(c.habitId), t(c.skipped ? "Não se aplica" : c.done ? "Feito" : "Por fazer")])),
    sheet("Chama", ["Data", "Dia completo", "Descanso", "Recuperado"], recent(state.streakDays).map(d => [day(d.date), yes(d.complete), yes(d.rest), yes(d.restored)])),
    sheet("Corridas", ["Data", "Tipo", "Distância (km)", "Tempo (min)", "Ritmo (min/km)", "Batimentos", "Como correu", "Dor"],
      recent(run.runs).map(r => [day(r.date), t(r.walk ? "Caminhada" : "Corrida"), r.km, round(r.secs / 60, 2), round(r.secs / 60 / r.km, 2), r.hr, t(EFFORT[r.effort]), t(PAIN[r.pain])])),
    sheet("Planos de corrida", ["Começou", "Objetivo (km)", "Tempo do objetivo (min)", "Corridas por semana", "Estado", "Terminou"],
      run.plans.map(x => [day(x.startDate), x.goalKm, x.targetMin, x.perWeek, t(PLAN[x.status] ?? x.status), day(x.endedOn)])),
    // Uma linha por série, para poderes filtrar e fazer gráficos.
    sheet("Ginásio", ["Data", "Hora", "Treino", "Duração (min)", "Exercício", "Série", "Aquecimento", "Peso (kg)", "Repetições", "Segundos", "Minutos", "Distância (km)", "Quantas ainda fazias", "Um lado de cada vez"],
      recent(gym.logs).flatMap(l => l.list.flatMap(e => { let n = 0; const k = kind(e.id); return e.sets.map(s => [day(l.date), l.time, l.name, l.min || null, nameOf(e.id), s.warm ? null : ++n, yes(s.warm), k === "cardio" ? null : s.kg, k === "kg" ? s.reps : null, k === "time" ? s.reps : null, k === "cardio" ? s.reps : null, k === "cardio" ? s.kg || null : null, s.rir ?? null, yes(sided(e.id))]); }))),
    sheet("Recordes do ginásio", ["Exercício", "Peso (kg)", "Repetições", "Segundos", "Minutos", "Data"],
      lifts.map(id => ({ id, r: recordOf(id, gym.logs), k: kind(id) })).filter(x => x.r).map(({ id, r, k }) => [nameOf(id), k === "cardio" ? null : r.s.kg, k === "kg" ? r.s.reps : null, k === "time" ? r.s.reps : null, k === "cardio" ? r.s.reps : null, day(r.date)])),
    sheet("Plano do ginásio", ["Treino", "Dias", "Hora", "Exercício", "Séries", "Repetições, segundos ou minutos", "Descanso (s)", "Nota"],
      gym.workouts.flatMap(w => w.ex.map(e => [w.name, w.days.map(d => DAY_SHORT[d]).join(", "), w.time, nameOf(e.id), e.n, e.reps, e.rest, gym.prefs.notes[e.id] ?? null]))),
    sheet("Medidas do corpo", ["Data", "Medida", "Valor (cm)"], recent(gym.measures).map(m => [day(m.date), t(BODY[m.kind]), m.value])),
    sheet("Objetivos do ginásio", ["Grupo", "Séries por semana", "Prioridade"], gym.workouts.length || gym.logs.length ? GROUPS.map(g => [t(g.name), gym.prefs.goals[g.id], yes(gym.prefs.prio.includes(g.id))]) : []),
    sheet("Carros", ["Carro", "Ano", "Combustível", "Cor", "Matrícula", "Primeira matrícula", "Última inspeção", "Renovação do seguro", "Última mudança de óleo (km)", "Óleo de quantos em quantos km", "Km iniciais"],
      car.cars.map(c => [carName(c.id), c.year, t(FUELS[c.fuel]), c.color, c.plate, day(c.registrationDate), day(c.lastInspectionDate), day(c.insuranceRenewalDate), c.lastOilKm, c.oilIntervalKm, c.initialKm])),
    sheet("Abastecimentos", ["Data", "Hora", "Carro", "Km", "Litros", "Total (€)", "Preço por litro (€)", "Depósito cheio", "Posto"],
      recent(car.refuels).map(r => [day(r.date), r.time, carName(r.carId), r.odometer, r.liters, r.total, round(pricePerLiter(r), 3), yes(r.fullTank), r.station])),
    sheet("Despesas do carro", ["Data", "Carro", "Categoria", "Valor (€)", "Km", "Notas"], recent(car.expenses).map(e => [day(e.date), carName(e.carId), t(CAR_COSTS[e.category]), e.amount, e.odometer, e.notes])),
    sheet("Dinheiro", ["Data", "Tipo", "Categoria", "Valor (€)", "Nota"],
      recent(money.transactions).map(x => [day(x.date), t(x.kind === "expense" ? "Despesa" : "Receita"), label(x.kind === "expense" ? MONEY_OUT : MONEY_IN, x.category), x.amount, x.note])),
    sheet("Orçamentos", ["Categoria", "Limite por mês (€)"], money.budgets.map(b => [label(MONEY_OUT, b.category), b.limit])),
    sheet("Poupanças", ["Objetivo", "Meta (€)", "Já tens (€)", "Prazo"], money.goals.map(g => [g.name, g.target, g.saved, day(g.deadline)])),
    sheet("Horário", ["Data", "Início", "Fim", "Título", "Local"], timetableRows(agenda.timetable.events)),
  ].filter(s => s.rows.length);

  const about = sheet("Perfil", ["O quê", "Valor"], [
    [t("Exportado em"), day(today)],
    [t("Sexo"), t(p.gender === "female" ? "Feminino" : "Masculino")], [t("Idade"), p.age], [t("Altura (cm)"), p.height], [t("Peso (kg)"), p.weight],
    [t("Atividade"), t(activities[p.activity].label)], [t("Objetivo"), t(goals[p.goal].label)],
    [t("Copos de água por dia"), agenda.settings.waterGoal],
    ...(agenda.settings.stepGoal ? [[t("Objetivo de passos por dia"), agenda.settings.stepGoal]] : []),
    ...all.map(s => [t("Linhas em {0}", s.name), s.rows.length]),
  ]);
  // Os gráficos vêm primeiro: é a folha que se vê ao abrir.
  const charts = exportCharts(state, today);
  return [...(charts.length ? [{ name: t("Gráficos"), head: [t("Os teus gráficos. Os números estão na última folha.")], rows: [], charts, chartData: t("Dados dos gráficos") }] : []), about, ...all];
}

// As aulas vêm com data e hora juntas, na hora de Portugal ou em UTC.
function timetableRows(events) {
  const pad = n => String(n).padStart(2, "0");
  const split = v => {
    if (!v) return {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return { date: v };
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? {} : { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
  };
  return events.map(e => ({ e, a: split(e.start), b: split(e.end) })).filter(x => x.a.date).sort((x, y) => String(x.e.start).localeCompare(String(y.e.start)))
    .map(({ e, a, b }) => [day(a.date), e.allDay ? null : a.time, e.allDay ? null : b.time, e.title, e.location]);
}
