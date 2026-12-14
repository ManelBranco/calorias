// listsUI.js
// Secção "Listas" da Agenda: um cartão por lista, itens com caixa de marcar.
// Tudo é construído com DOM/textContent (nomes e textos vêm do utilizador e da sincronização).

import { state, onChange } from "../state.js";
import {
  addList, renameList, removeList, restoreList,
  addListItem, toggleListItem, removeListItem, clearDoneItems, restoreListItems,
} from "./agendaState.js";
import { showToast } from "../utils.js";

const NAME_MAX = 60;
const ITEM_MAX = 200;

let root = null;
let openListId = null;
let renamingId = null;
let creating = false;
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
  return p;
}

// ---------- Ações ----------

function handleAddItem(list, input) {
  const text = validText(input.value, ITEM_MAX, list.id, "Escreve o que queres adicionar.");
  if (text === null) { render(); focusAdd(list.id); return; }
  addListItem(list.id, text); // dispara onChange -> render
  const again = root.querySelector(`input[data-add="${CSS.escape(list.id)}"]`);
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
  if (name === null) { render(); focusById("rename-input"); return; }
  renamingId = null;
  renameList(list.id, name);
}

function handleCreate(input) {
  const name = validText(input.value, NAME_MAX, "new", "Escreve o nome da lista.");
  if (name === null) { render(); focusById("new-list-input"); return; }
  creating = false;
  openListId = addList(name).id;
  render();
}

// ---------- Render ----------

function focusById(id) {
  const node = root.querySelector(`[data-focus="${id}"]`);
  if (node) { node.focus(); node.select?.(); }
}

function focusAdd(listId) {
  const node = root.querySelector(`input[data-add="${CSS.escape(listId)}"]`);
  if (node) node.focus();
}

function buildItem(item) {
  const li = el("li", item.done ? "list-item done" : "list-item");
  const label = el("label", "list-item-label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = item.done;
  box.addEventListener("change", () => toggleListItem(item.id));
  label.append(box, el("span", "list-item-text", item.text));
  const del = button("✕", "icon-button list-item-delete", () => removeListItem(item.id), `Apagar "${item.text}"`);
  li.append(label, del);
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
  input.dataset.add = list.id;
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
  input.dataset.focus = "rename-input";
  if (errors.has("rename")) input.setAttribute("aria-invalid", "true");
  const save = el("button", "secondary-button", "Guardar");
  save.type = "submit";
  form.append(input, save, button("Cancelar", "text-button", () => { renamingId = null; errors.delete("rename"); render(); }));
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
    el("span", "list-chevron", isOpen ? "▾" : "▸"),
  );
  toggle.addEventListener("click", () => {
    openListId = isOpen ? null : list.id;
    renamingId = null;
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
      button("Renomear", "text-button", () => { renamingId = list.id; errors.delete("rename"); render(); focusById("rename-input"); }),
      button("Apagar lista", "text-button danger-text", () => handleDeleteList(list)),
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
    body.append(button("Limpar marcados", "text-button", () => handleClearDone(list)));
  }
  card.append(body);
  return card;
}

function buildNewList() {
  const wrap = el("div", "list-new");
  if (!creating) {
    wrap.append(button("+ Nova lista", "secondary-button", () => {
      creating = true; errors.delete("new"); render(); focusById("new-list-input");
    }));
    return wrap;
  }
  const form = el("form", "list-add-form");
  form.autocomplete = "off";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Nome da lista";
  input.setAttribute("aria-label", "Nome da nova lista");
  input.dataset.focus = "new-list-input";
  if (errors.has("new")) input.setAttribute("aria-invalid", "true");
  const create = el("button", "secondary-button", "Criar");
  create.type = "submit";
  form.append(input, create, button("Cancelar", "text-button", () => { creating = false; errors.delete("new"); render(); }));
  form.addEventListener("submit", e => { e.preventDefault(); handleCreate(input); });
  wrap.append(form, errorLine("new"));
  return wrap;
}

function render() {
  if (!root) return;
  // Preserva o que o utilizador está a escrever (o render reconstrói os inputs).
  const active = document.activeElement;
  const keep = active && root.contains(active) && active.tagName === "INPUT" && active.type === "text"
    ? { sel: active.dataset.add ? `input[data-add="${CSS.escape(active.dataset.add)}"]` : `input[data-focus="${active.dataset.focus}"]`,
        value: active.value, start: active.selectionStart, end: active.selectionEnd }
    : null;

  if (openListId && !state.agenda.lists.some(l => l.id === openListId)) openListId = null;
  const lists = [...state.agenda.lists].sort(byPosition);
  const children = lists.map(buildList);
  if (lists.length === 0) children.push(el("p", "list-empty", "Ainda não tens listas."));
  children.push(buildNewList());
  root.replaceChildren(...children);

  if (keep) {
    const node = root.querySelector(keep.sel);
    if (node) {
      node.value = keep.value;
      node.focus();
      try { node.setSelectionRange(keep.start, keep.end); } catch { /* ignora */ }
    }
  }
}

export function init() {
  root = document.querySelector("#agendaLists");
  if (!root) return;
  onChange(render);
  render();
}
