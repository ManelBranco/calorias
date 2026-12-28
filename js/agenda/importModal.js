// importModal.js
// Importar datas de um Excel para a Agenda: escolher ficheiro, rever e juntar.
// O ficheiro é lido no aparelho e não é enviado para lado nenhum.

import { state } from "../state.js";
import { addEntries, removeEntries } from "./agendaState.js";
import { createDialog } from "../car/dialogs.js";
import { showToast, todayLocal, parseLocalDate } from "../utils.js";
import { locale } from "../i18n.js";
import { readXlsx } from "./xlsx.js";
import { findDates } from "./excelDates.js";

const $ = selector => document.querySelector(selector);
const MAX_FILE = 10 * 1024 * 1024;
const MAX_ENTRIES = 300;
const whenFormat = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

let dialog = null;
let found = []; // tudo o que o ficheiro tem
let shown = []; // só o ano escolhido
let request = 0;

function setStatus(text) { $("#importStatus").textContent = text; }

function renderCount() {
  const n = shown.filter(f => f.on).length;
  const save = $("#importSave");
  save.disabled = n === 0;
  save.textContent = n === 1 ? "Juntar 1 data" : `Juntar ${n} datas`;
}

// Num calendário com vários anos e épocas, escolhe-se o ano e que épocas entram.
const EPOCHS = { continua: "Avaliação contínua", normal: "Exame normal", recurso: "Recurso", especial: "Época especial" };

function renderEpochs() {
  const open = shown.filter(f => f.epoch && !f.exists && !f.past);
  const epochs = Object.keys(EPOCHS).filter(k => open.some(f => f.epoch === k));
  $("#importEpochs").hidden = epochs.length < 2;
  $("#importEpochs").replaceChildren(...epochs.map(key => {
    const items = open.filter(f => f.epoch === key);
    const chip = document.createElement("button");
    chip.type = "button";
    chip.textContent = EPOCHS[key];
    chip.setAttribute("aria-pressed", String(items.every(f => f.on)));
    chip.addEventListener("click", () => {
      const on = !items.every(f => f.on);
      items.forEach(f => { f.on = on; });
      render();
      [...$("#importEpochs").children].find(c => c.textContent === chip.textContent)?.focus();
    });
    return chip;
  }));
}

function showYear() {
  const year = $("#importYear").value;
  shown = found.filter(f => !f.year || f.year === year).slice(0, MAX_ENTRIES);
  render();
}

function renderYears() {
  const years = [...new Set(found.map(f => f.year).filter(Boolean))].sort();
  $("#importYearField").hidden = years.length < 2;
  $("#importYear").replaceChildren(...years.map(y => new Option(y, y)));
  showYear();
}

function render() {
  renderEpochs();
  $("#importList").replaceChildren(...shown.map(item => {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = item.on;
    box.disabled = item.exists;
    box.addEventListener("change", () => { item.on = box.checked; renderEpochs(); renderCount(); });
    const name = document.createElement("span");
    name.textContent = item.title;
    const small = document.createElement("small");
    small.append(`${whenFormat.format(parseLocalDate(item.date))}${item.startTime ? `, ${item.startTime}${item.endTime ? `–${item.endTime}` : ""}` : ""}`);
    if (item.exists) {
      const note = document.createElement("span");
      note.textContent = "Já está na agenda";
      small.append(" · ", note);
    }
    label.append(box, name, small);
    li.append(label);
    return li;
  }));
  $("#importSave").hidden = shown.length === 0;
  renderCount();
}

async function handleFile(file) {
  const mine = ++request;
  found = [];
  renderYears();
  if (file.size > MAX_FILE) return setStatus("O ficheiro é demasiado grande.");
  setStatus("A ler o ficheiro…");
  try {
    const today = todayLocal();
    const list = findDates(await readXlsx(await file.arrayBuffer()), today);
    if (mine !== request) return undefined;
    const known = new Set(state.agenda.entries.map(e => `${e.date}|${e.title}`));
    // As que já passaram aparecem no fim, por marcar. O recurso e a época especial também
    // vêm por marcar: só interessam a quem lá for.
    found = list.map(f => {
      const exists = known.has(`${f.date}|${f.title}`);
      const past = f.date < today;
      return { ...f, exists, past, on: !exists && !past && !["recurso", "especial"].includes(f.epoch) };
    }).sort((a, b) => a.past - b.past);
  } catch (err) {
    if (mine !== request) return undefined;
    return setStatus(err.message === "too_large" ? "O ficheiro é demasiado grande." : "Não consegui ler. Guarda o ficheiro como .xlsx e tenta outra vez.");
  }
  renderYears();
  return setStatus(found.length ? "Confirma as datas antes de juntar." : "Não encontrei datas neste ficheiro.");
}

function save() {
  const created = addEntries(shown.filter(f => f.on).map(({ title, date, startTime, endTime, notes }) => ({
    // Sem hora de fim não pode ser evento: fica como tarefa, com a hora de início se houver.
    kind: startTime && endTime ? "event" : "task", title, date, startTime, endTime, notes,
  })));
  dialog.close();
  showToast(created.length === 1 ? "1 data na agenda." : `${created.length} datas na agenda.`, {
    actionLabel: "Anular",
    onAction: () => removeEntries(created.map(e => e.id)),
  });
}

export function init() {
  dialog = createDialog("importModal", { onClose: () => { request++; } });
  $("#importExcelButton").addEventListener("click", () => {
    found = [];
    renderYears();
    setStatus("");
    dialog.open($("#importPick"));
  });
  $("#importPick").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) handleFile(file);
  });
  $("#importYear").addEventListener("change", showYear);
  $("#importSave").addEventListener("click", save);
}
