// listsUI.js
// Secção "Listas" da Agenda: um cartão por lista, itens com caixa de marcar.
// Tudo é construído com DOM/textContent (nomes e textos vêm do utilizador e da sincronização).

import { state, onChange } from "../state.js";
import {
  addList, renameList, removeList, restoreList,
  addListItem, toggleListItem, removeListItem, setListItemDue, clearDoneItems, restoreListItems,
} from "./agendaState.js";
import { showToast } from "../utils.js";
import { icon } from "../icons.js";
import { locale } from "../i18n.js";

const NAME_MAX = 60;
const ITEM_MAX = 200;

let root = null;
let openListId = null;
let renamingId = null;
let creating = false;
// Editor do dia/hora de um item: { id, date, time } (rascunho que sobrevive a re-renders).
let dueEditing = null;
// Mensagens de erro de validação por campo ("new", "rename", ou id da lista).
const errors = new Map();

const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, onClick, ariaLabel) {
  const b = el("button", className, label);
  b.type = "button";
  if (ariaLabel) b.setAttribute("aria-label", ariaLabel);
  b.addEventListener("click", onClick);
  return b;
}

// Valida texto de nome/item: 1..max depois de aparar. Devolve o texto ou null.
function validText(raw, max, key, emptyMsg) {
  const text = raw.trim();
  if (!text) { errors.set(key, emptyMsg); return null; }
  if (text.length > max) { errors.set(key, `Máximo de ${max} caracteres.`); return null; }
  errors.delete(key);
  return text;
}

function errorLine(key) {
  const p = el("p", "list-error", errors.get(key) || "");
  p.setAttribute("role", "alert");
  p.dataset.err = key;
  return p;
}

// Chave estável de foco: sobrevive à reconstrução do DOM.
function keyed(node, key) {
  node.dataset.key = key;
  return node;
}

// Ao escrever, o erro desse campo desaparece.
function clearErrorOnInput(input, key) {
  input.addEventListener("input", () => {
    if (!errors.has(key)) return;
    errors.delete(key);
    input.removeAttribute("aria-invalid");
    const line = root.querySelector(`[data-err="${CSS.escape(key)}"]`);
    if (line) line.textContent = "";
  });
}

// Corre uma mutação; se o estado a recusar, mostra mensagem amigável e devolve undefined.
function tryMutate(key, fn) {
  try {
    return fn();
  } catch {
    errors.set(key, "Não foi possível guardar. Verifica o texto e tenta de novo.");
    return undefined;
  }
}

let pendingFocus = null;

// ---------- Ações ----------

function handleAddItem(list, input) {
  const text = validText(input.value, ITEM_MAX, list.id, "Escreve o que queres adicionar.");
  pendingFocus = `add:${list.id}`;
  if (text === null) { render(); return; }
  if (!tryMutate(list.id, () => addListItem(list.id, text))) { render(); return; } // onChange já renderizou em caso de sucesso
  const again = root.querySelector(`input[data-key="${CSS.escape(`add:${list.id}`)}"]`);
  if (again) { again.value = ""; again.focus(); }
}

function handleClearDone(list) {
  const removed = clearDoneItems(list.id);
  if (removed.length === 0) return;
  showToast(removed.length === 1 ? "1 item limpo." : `${removed.length} itens limpos.`, {
    actionLabel: "Anular",
    onAction: () => restoreListItems(removed),
  });
}

function handleDeleteList(list) {
  const count = state.agenda.listItems.filter(i => i.listId === list.id).length;
  const extra = count ? ` e os ${count} itens` : "";
  if (!window.confirm(`Apagar a lista "${list.name}"${extra}?`)) return;
  const removed = removeList(list.id);
  if (openListId === list.id) openListId = null;
  showToast("Lista apagada.", { actionLabel: "Anular", onAction: () => restoreList(removed) });
}

function handleRename(list, input) {
  const name = validText(input.value, NAME_MAX, "rename", "Escreve o nome da lista.");
  pendingFocus = "rename-input";
  if (name === null) { render(); return; }
  if (tryMutate("rename", () => renameList(list.id, name)) === undefined) { render(); return; }
  renamingId = null;
  pendingFocus = `rename-btn:${list.id}`;
  render();
}

function handleCreate(input) {
  const name = validText(input.value, NAME_MAX, "new", "Escreve o nome da lista.");
  pendingFocus = "new-list-input";
  if (name === null) { render(); return; }
  const created = tryMutate("new", () => addList(name));
  if (!created) { render(); return; }
  creating = false;
  openListId = created.id;
  pendingFocus = `add:${created.id}`;
  render();
}

function dueLabel(item) {
  if (!item.dueDate) return "";
  const [y, m, d] = item.dueDate.split("-").map(Number);
  const weekday = new Date(y, m - 1, d).toLocaleDateString(locale, { weekday: "long" }).slice(0, 3).toLowerCase();
  const day = `${weekday} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
  return item.dueTime ? `${day} ${item.dueTime}` : day;
}

function openDueEditor(item) {
  if (dueEditing?.id === item.id) {
    dueEditing = null; errors.delete(`due:${item.id}`);
    pendingFocus = `due-btn:${item.id}`;
  } else {
    dueEditing = { id: item.id, date: item.dueDate || "", time: item.dueTime || "" };
    errors.delete(`due:${item.id}`);
    pendingFocus = `due-date:${item.id}`;
  }
  render();
}

function saveDue(item) {
  const { date, time } = dueEditing;
  const key = `due:${item.id}`;
  if (time && !date) {
    errors.set(key, "Escolhe primeiro o dia.");
    pendingFocus = `due-date:${item.id}`;
    return render();
  }
  errors.delete(key);
  if (tryMutate(key, () => setListItemDue(item.id, { dueDate: date || null, dueTime: time || null })) === undefined) {
    pendingFocus = `due-date:${item.id}`;
    return render();
  }
  dueEditing = null;
  pendingFocus = `due-btn:${item.id}`;
  render();
}

function clearDue(item) {
  errors.delete(`due:${item.id}`);
  setListItemDue(item.id, { dueDate: null, dueTime: null });
  dueEditing = null;
  pendingFocus = `due-btn:${item.id}`;
  render();
}

function buildDueEditor(item) {
  const form = el("form", "list-due-editor");
  const date = document.createElement("input");
  date.type = "date";
  date.value = dueEditing.date;
  date.setAttribute("aria-label", `Dia de "${item.text}"`);
  keyed(date, `due-date:${item.id}`);
  const time = document.createElement("input");
  time.type = "time";
  time.value = dueEditing.time;
  time.setAttribute("aria-label", `Hora de "${item.text}"`);
  keyed(time, `due-time:${item.id}`);
  const err = errors.get(`due:${item.id}`);
  if (err) (dueEditing.time && !dueEditing.date ? date : form).setAttribute("aria-invalid", "true");
  date.addEventListener("input", () => { dueEditing.date = date.value; clearDueError(item, form, date); });
  time.addEventListener("input", () => { dueEditing.time = time.value; clearDueError(item, form, date); });
  const save = el("button", "secondary-button", "Guardar");
  save.type = "submit";
  form.append(date, time, save, keyed(button("Tirar data", "text-button", () => clearDue(item)), `due-clear:${item.id}`));
  form.addEventListener("submit", e => { e.preventDefault(); saveDue(item); });
  const line = errorLine(`due:${item.id}`);
  line.style.flexBasis = "100%";
  form.append(line);
  return form;
}

function clearDueError(item, form, date) {
  const key = `due:${item.id}`;
  if (!errors.has(key)) return;
  errors.delete(key);
  date.removeAttribute("aria-invalid");
  const line = form.querySelector(`[data-err="${CSS.escape(key)}"]`);
  if (line) line.textContent = "";
}

// ---------- Render ----------

function buildItem(item) {
  const li = el("li", item.done ? "list-item done" : "list-item");
  const label = el("label", "list-item-label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = item.done;
  keyed(box, `check:${item.id}`);
  box.addEventListener("change", () => toggleListItem(item.id));
  const textCol = el("span", "list-item-col");
  textCol.append(el("span", "list-item-text", item.text));
  if (item.dueDate) textCol.append(el("span", "list-item-due", dueLabel(item)));
  label.append(box, textCol);
  const dueBtn = keyed(button("", "icon-button list-item-due-btn", () => openDueEditor(item), `Data de "${item.text}"`), `due-btn:${item.id}`);
  dueBtn.append(icon("clock"));
  dueBtn.setAttribute("aria-expanded", String(dueEditing?.id === item.id));
  const del = keyed(button("", "icon-button list-item-delete", () => removeListItem(item.id), `Apagar "${item.text}"`), `del:${item.id}`);
  del.append(icon("x"));
  li.append(label, dueBtn, del);
  if (dueEditing?.id === item.id) li.append(buildDueEditor(item));
  return li;
}

function buildAddForm(list) {
  const form = el("form", "list-add-form");
  form.autocomplete = "off";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Adicionar…";
  input.maxLength = ITEM_MAX + 40; // folga: o excesso é recusado com mensagem, não cortado em silêncio
  input.setAttribute("aria-label", `Adicionar a ${list.name}`);
  keyed(input, `add:${list.id}`);
  clearErrorOnInput(input, list.id);
  if (errors.has(list.id)) input.setAttribute("aria-invalid", "true");
  const add = el("button", "secondary-button", "Adicionar");
  add.type = "submit";
  form.append(input, add);
  form.addEventListener("submit", e => { e.preventDefault(); handleAddItem(list, input); });
  return form;
}

function buildNameEditor(list) {
  const form = el("form", "list-add-form");
  form.autocomplete = "off";
  const input = document.createElement("input");
  input.type = "text";
  input.value = list.name;
  input.setAttribute("aria-label", "Nome da lista");
  input.maxLength = NAME_MAX + 20;
  keyed(input, "rename-input");
  clearErrorOnInput(input, "rename");
  if (errors.has("rename")) input.setAttribute("aria-invalid", "true");
  const save = el("button", "secondary-button", "Guardar");
  save.type = "submit";
  form.append(input, save, keyed(button("Cancelar", "text-button", () => {
    renamingId = null; errors.delete("rename"); pendingFocus = `rename-btn:${list.id}`; render();
  }), "rename-cancel"));
  form.addEventListener("submit", e => { e.preventDefault(); handleRename(list, input); });
  return form;
}

function buildList(list) {
  const items = state.agenda.listItems.filter(i => i.listId === list.id).sort(byPosition);
  const todo = items.filter(i => !i.done).length;
  const isOpen = openListId === list.id;

  const card = el("article", "card list-card");
  const head = el("div", "list-head");
  const toggle = el("button", "list-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", String(isOpen));
  toggle.append(
    el("span", "list-name", list.name),
    el("span", "list-count", todo === 1 ? "1 por fazer" : `${todo} por fazer`),
    icon(isOpen ? "chevron-down" : "chevron-right", "list-chevron"),
  );
  keyed(toggle, `toggle:${list.id}`);
  toggle.addEventListener("click", () => {
    openListId = isOpen ? null : list.id;
    renamingId = null;
    errors.delete(list.id);
    errors.delete("rename");
    pendingFocus = `toggle:${list.id}`;
    render();
  });
  head.append(toggle);
  card.append(head);

  if (!isOpen) return card;

  const body = el("div", "list-body");
  if (renamingId === list.id) {
    body.append(buildNameEditor(list), errorLine("rename"));
  } else {
    const tools = el("div", "list-tools");
    tools.append(
      keyed(button("Renomear", "text-button", () => { renamingId = list.id; errors.delete("rename"); pendingFocus = "rename-input"; render(); }), `rename-btn:${list.id}`),
      keyed(button("Apagar lista", "text-button danger-text", () => handleDeleteList(list)), `delete-list:${list.id}`),
    );
    body.append(tools);
  }

  if (items.length === 0) {
    body.append(el("p", "list-empty", "Lista vazia."));
  } else {
    const ul = el("ul", "list-items");
    items.forEach(i => ul.append(buildItem(i)));
    body.append(ul);
  }

  body.append(buildAddForm(list), errorLine(list.id));
  if (items.some(i => i.done)) {
    body.append(keyed(button("Limpar marcados", "text-button", () => handleClearDone(list)), `clear:${list.id}`));
  }
  card.append(body);
  return card;
}

function buildNewList() {
  const wrap = el("div", "list-new");
  if (!creating) {
    wrap.append(keyed(button("+ Nova lista", "secondary-button", () => {
      creating = true; errors.delete("new"); pendingFocus = "new-list-input"; render();
    }), "new-list-btn"));
    return wrap;
  }
  const form = el("form", "list-add-form");
  form.autocomplete = "off";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Nome da lista";
  input.setAttribute("aria-label", "Nome da nova lista");
  input.maxLength = NAME_MAX + 20;
  keyed(input, "new-list-input");
  clearErrorOnInput(input, "new");
  if (errors.has("new")) input.setAttribute("aria-invalid", "true");
  const create = el("button", "secondary-button", "Criar");
  create.type = "submit";
  form.append(input, create, keyed(button("Cancelar", "text-button", () => {
    creating = false; errors.delete("new"); pendingFocus = "new-list-btn"; render();
  }), "new-list-cancel"));
  form.addEventListener("submit", e => { e.preventDefault(); handleCreate(input); });
  wrap.append(form, errorLine("new"));
  return wrap;
}

// Onde pôr o foco se o controlo focado desaparecer (item apagado, "Limpar marcados"...).
function fallbackKeys(activeKey) {
  const [role, id] = activeKey.split(/:(.+)/);
  const keys = role.startsWith("due-") ? [`due-btn:${id}`] : [];
  if (role === "check" || role === "del" || role.startsWith("due-")) {
    const li = root.querySelector(`[data-key="${CSS.escape(activeKey)}"]`)?.closest("li");
    const neighbour = li?.nextElementSibling || li?.previousElementSibling;
    const box = neighbour?.querySelector("input[type=checkbox]");
    if (box) keys.push(box.dataset.key);
    const listId = state.agenda.listItems.find(i => i.id === id)?.listId;
    if (listId) keys.push(`add:${listId}`, `toggle:${listId}`);
  }
  if (role === "clear" || role === "rename-btn") keys.push(`add:${id}`);
  if (openListId) keys.push(`add:${openListId}`, `toggle:${openListId}`);
  keys.push("new-list-btn");
  return keys;
}

function render() {
  shownLists = state.agenda.lists;
  shownItems = state.agenda.listItems;
  if (!root) return;
  // Preserva foco e texto (o render reconstrói tudo).
  const active = document.activeElement;
  const activeKey = active && root.contains(active) ? active.dataset.key : null;
  const wanted = pendingFocus || activeKey;
  const fallbacks = wanted ? fallbackKeys(wanted) : [];
  const typed = active && activeKey && active.tagName === "INPUT" && active.type === "text"
    ? { key: activeKey, value: active.value, start: active.selectionStart, end: active.selectionEnd }
    : null;
  pendingFocus = null;

  if (openListId && !state.agenda.lists.some(l => l.id === openListId)) openListId = null;
  const lists = [...state.agenda.lists].sort(byPosition);
  const children = lists.map(buildList);
  if (lists.length === 0) children.push(el("p", "list-empty", "Ainda não tens listas."));
  children.push(buildNewList());
  root.replaceChildren(...children);

  if (typed) {
    const node = root.querySelector(`[data-key="${CSS.escape(typed.key)}"]`);
    if (node) {
      node.value = typed.value;
      try { node.setSelectionRange(typed.start, typed.end); } catch { /* ignora */ }
    }
  }
  if (wanted) {
    for (const key of [wanted, ...fallbacks]) {
      const node = root.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (node) { node.focus(); if (key === "rename-input") node.select(); break; }
    }
  }
}

// Só redesenha quando as listas ou os itens mudam (não a cada tecla no Perfil,
// troca de tema ou alteração no Diário).
let shownLists = null;
let shownItems = null;
function renderIfChanged() {
  const { lists, listItems } = state.agenda;
  if (lists === shownLists && listItems === shownItems) return;
  render();
}

export function init() {
  root = document.querySelector("#agendaLists");
  if (!root) return;
  onChange(renderIfChanged);
  render();
}
