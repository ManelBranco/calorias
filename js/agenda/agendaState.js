// agendaState.js
// Estado da Agenda: tarefas/eventos, listas, itens de lista, definições do
// sono e cópia local do horário. Como no diário, cada alteração aplica-se
// primeiro localmente e vai para a fila da conta (se houver).

import {
  state, mutate, syncUserId, createId,
  normalizeEntry, normalizeList, normalizeListItem, normalizeSettings,
} from "../state.js";
import {
  syncEntryUpsert, syncEntryDelete,
  syncListUpsert, syncListDelete,
  syncListItemUpsert, syncListItemDelete,
  syncSettingsUpsert, getPendingKeys, remapOutboxLists,
} from "../supabase/dataService.js";
import { rowToEntry, rowToList, rowToListItem, rowToSettings } from "../supabase/mappers.js";
import { todayLocal } from "../utils.js";
import { mergeCollection, reconcileDefaultLists, mergeSettings } from "../sync/merge.js";

export const DEFAULT_LISTS = [
  { name: "Compras", slug: "compras" },
  { name: "Não esquecer", slug: "nao_esquecer" },
];

const agenda = () => state.agenda;

function setAgenda(patch) {
  mutate(s => ({ ...s, agenda: { ...s.agenda, ...patch } }));
}

// Chama fn(userId) só quando há uma conta para onde enviar.
function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}

const nextPosition = list => list.reduce((max, x) => Math.max(max, x.position), -1) + 1;

// ---------- Tarefas e eventos ----------

export function addEntry(data) {
  const entry = normalizeEntry({ ...data, id: createId() });
  if (!entry) throw new Error("Entrada inválida");
  setAgenda({ entries: [...agenda().entries, entry] });
  withUser(userId => syncEntryUpsert(entry, userId));
  return entry;
}

// Várias de uma vez (intervalo de datas, Excel): um só registo local. Devolve as criadas.
export function addEntries(list) {
  const entries = list.map(data => normalizeEntry({ ...data, id: createId() }));
  if (entries.some(e => !e)) throw new Error("Entrada inválida");
  if (!entries.length) return entries;
  setAgenda({ entries: [...agenda().entries, ...entries] });
  withUser(userId => entries.forEach(e => syncEntryUpsert(e, userId)));
  return entries;
}

export function removeEntries(ids) {
  const gone = new Set(ids);
  const removed = agenda().entries.filter(e => gone.has(e.id));
  if (!removed.length) return removed;
  setAgenda({ entries: agenda().entries.filter(e => !gone.has(e.id)) });
  withUser(userId => removed.forEach(e => syncEntryDelete(e.id, userId)));
  return removed;
}

export function updateEntry(id, patch) {
  const current = agenda().entries.find(e => e.id === id);
  if (!current) return undefined;
  const updated = normalizeEntry({ ...current, ...patch, id });
  // Uma tarefa feita que muda para um dia que ainda não chegou volta a estar por fazer.
  if (updated && updated.date !== current.date && updated.date > todayLocal()) updated.done = false;
  if (!updated) throw new Error("Entrada inválida");
  setAgenda({ entries: agenda().entries.map(e => (e.id === id ? updated : e)) });
  withUser(userId => syncEntryUpsert(updated, userId));
  return updated;
}

export function removeEntry(id) {
  const removed = agenda().entries.find(e => e.id === id);
  if (!removed) return undefined;
  setAgenda({ entries: agenda().entries.filter(e => e.id !== id) });
  withUser(userId => syncEntryDelete(id, userId));
  return removed;
}

// "Anular": volta a pôr entradas removidas (mesmo id).
export function restoreEntries(entries) {
  const existing = new Set(agenda().entries.map(e => e.id));
  const toRestore = (entries || []).filter(e => e && !existing.has(e.id)).map(normalizeEntry).filter(Boolean);
  if (toRestore.length === 0) return;
  setAgenda({ entries: [...agenda().entries, ...toRestore] });
  withUser(userId => toRestore.forEach(e => syncEntryUpsert(e, userId)));
}

export function toggleEntryDone(id) {
  const current = agenda().entries.find(e => e.id === id);
  if (!current) return undefined;
  return updateEntry(id, { done: !current.done });
}

// ---------- Listas ----------

export function addList(name) {
  const list = normalizeList({ id: createId(), name, slug: null, position: nextPosition(agenda().lists) });
  if (!list) throw new Error("Nome de lista inválido");
  setAgenda({ lists: [...agenda().lists, list] });
  withUser(userId => syncListUpsert(list, userId));
  return list;
}

export function renameList(id, name) {
  const current = agenda().lists.find(l => l.id === id);
  if (!current) return undefined;
  const updated = normalizeList({ ...current, name });
  if (!updated) throw new Error("Nome de lista inválido");
  setAgenda({ lists: agenda().lists.map(l => (l.id === id ? updated : l)) });
  withUser(userId => syncListUpsert(updated, userId));
  return updated;
}

// No servidor os itens caem em cascata; aqui são removidos à mão.
export function removeList(id) {
  const list = agenda().lists.find(l => l.id === id);
  if (!list) return { list: undefined, items: [] };
  const items = agenda().listItems.filter(i => i.listId === id);
  setAgenda({
    lists: agenda().lists.filter(l => l.id !== id),
    listItems: agenda().listItems.filter(i => i.listId !== id),
  });
  withUser(userId => syncListDelete(id, userId));
  return { list, items };
}

// "Anular" de removeList: a lista vai primeiro para a fila (chave estrangeira).
export function restoreList({ list, items } = {}) {
  const restored = normalizeList(list);
  if (!restored || agenda().lists.some(l => l.id === restored.id)) return;
  const existing = new Set(agenda().listItems.map(i => i.id));
  const restoredItems = (items || [])
    .map(normalizeListItem)
    .filter(i => i && i.listId === restored.id && !existing.has(i.id));
  setAgenda({ lists: [...agenda().lists, restored], listItems: [...agenda().listItems, ...restoredItems] });
  withUser(userId => {
    syncListUpsert(restored, userId);
    restoredItems.forEach(i => syncListItemUpsert(i, userId));
  });
}

// ---------- Itens de lista ----------

export function addListItem(listId, text) {
  if (!agenda().lists.some(l => l.id === listId)) return undefined;
  const siblings = agenda().listItems.filter(i => i.listId === listId);
  const item = normalizeListItem({ id: createId(), listId, text, done: false, position: nextPosition(siblings) });
  if (!item) throw new Error("Item inválido");
  setAgenda({ listItems: [...agenda().listItems, item] });
  withUser(userId => syncListItemUpsert(item, userId));
  return item;
}

export function toggleListItem(id) {
  const current = agenda().listItems.find(i => i.id === id);
  if (!current) return undefined;
  const updated = { ...current, done: !current.done };
  setAgenda({ listItems: agenda().listItems.map(i => (i.id === id ? updated : i)) });
  withUser(userId => syncListItemUpsert(updated, userId));
  return updated;
}

// Dia e hora de um item (hora só com dia). Aceita { dueDate: null } para tirar a data.
export function setListItemDue(id, { dueDate = null, dueTime = null } = {}) {
  const current = agenda().listItems.find(i => i.id === id);
  if (!current) return undefined;
  const updated = normalizeListItem({ ...current, dueDate, dueTime });
  setAgenda({ listItems: agenda().listItems.map(i => (i.id === id ? updated : i)) });
  withUser(userId => syncListItemUpsert(updated, userId));
  return updated;
}

// Camadas do calendário: só locais, não vão para a fila.
export function setCalendarLayer(layer, visible) {
  if (!Object.hasOwn(agenda().layers, layer)) return;
  setAgenda({ layers: { ...agenda().layers, [layer]: !!visible } });
}

export function removeListItem(id) {
  const removed = agenda().listItems.find(i => i.id === id);
  if (!removed) return undefined;
  setAgenda({ listItems: agenda().listItems.filter(i => i.id !== id) });
  withUser(userId => syncListItemDelete(id, userId));
  return removed;
}

// Apaga os itens feitos de uma lista. Devolve-os para permitir "Anular".
export function clearDoneItems(listId) {
  const removed = agenda().listItems.filter(i => i.listId === listId && i.done);
  if (removed.length === 0) return removed;
  const ids = new Set(removed.map(i => i.id));
  setAgenda({ listItems: agenda().listItems.filter(i => !ids.has(i.id)) });
  withUser(userId => removed.forEach(i => syncListItemDelete(i.id, userId)));
  return removed;
}

export function restoreListItems(items) {
  const existing = new Set(agenda().listItems.map(i => i.id));
  const listIds = new Set(agenda().lists.map(l => l.id));
  const toRestore = (items || [])
    .map(normalizeListItem)
    .filter(i => i && !existing.has(i.id) && listIds.has(i.listId));
  if (toRestore.length === 0) return;
  setAgenda({ listItems: [...agenda().listItems, ...toRestore] });
  withUser(userId => toRestore.forEach(i => syncListItemUpsert(i, userId)));
}

// ---------- Definições e horário ----------

// Envio das definições com atraso: quando dispara, lê as definições e a conta
// atuais (não as do momento em que foi pedido) e flushPendingSettings() envia
// já o que estiver pendente (usado antes de terminar sessão).
let settingsTimer = null;

export function flushPendingSettings() {
  if (settingsTimer === null) return;
  clearTimeout(settingsTimer);
  settingsTimer = null;
  withUser(userId => syncSettingsUpsert(agenda().settings, userId));
}

function syncSettingsDebounced() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(flushPendingSettings, 600);
}

export function updateSettings(patch) {
  const settings = normalizeSettings({ ...agenda().settings, ...patch });
  setAgenda({ settings });
  withUser(() => syncSettingsDebounced());
  return settings;
}

// hasTimetable é só do cliente: não passa por updateSettings (não vai para a fila).
export function setHasTimetable(value) {
  setAgenda({ settings: { ...agenda().settings, hasTimetable: !!value } });
}

// Cópia local do horário (só no browser; nunca vai para a fila).
export function setTimetableCache({ events, fetchedAt }) {
  setAgenda({
    timetable: {
      events: Array.isArray(events) ? events : [],
      fetchedAt: typeof fetchedAt === "string" ? fetchedAt : null,
    },
  });
}

// Cria "Compras" e "Não esquecer" uma única vez por conta (flag
// defaultListsCreated). Não cria um slug que já exista localmente.
export function ensureDefaultLists() {
  const { lists, settings } = agenda();
  if (settings.defaultListsCreated) return;
  let position = nextPosition(lists);
  const created = DEFAULT_LISTS
    .filter(d => !lists.some(l => l.slug === d.slug))
    .map(d => normalizeList({ id: createId(), name: d.name, slug: d.slug, position: position++ }));
  const nextSettings = { ...settings, defaultListsCreated: true };
  setAgenda({ lists: [...lists, ...created], settings: nextSettings });
  withUser(userId => {
    created.forEach(l => syncListUpsert(l, userId));
    syncSettingsUpsert(nextSettings, userId);
  });
}

// ---------- Merge no login ----------

const mapRows = (rows, toLocal, normalize) =>
  (Array.isArray(rows) ? rows : []).map(r => normalize(toLocal(r))).filter(Boolean);

// Chamada por mergeRemoteState com o mesmo ownerIsNull. Regras em sync/merge.js.
// Põe na fila o que falta enviar e devolve a parte da Agenda a gravar; quem
// chama grava-a junto com o ownerId num único commit.
export function mergeRemoteAgenda(remote, userId, ownerIsNull) {
  const local = agenda();
  const remoteEntries = mapRows(remote.agendaEntries, rowToEntry, normalizeEntry);
  const remoteLists = mapRows(remote.lists, rowToList, normalizeList);
  const remoteItems = mapRows(remote.listItems, rowToListItem, normalizeListItem);
  const remoteSettings = remote.settings ? normalizeSettings(rowToSettings(remote.settings)) : null;

  // 1) Listas por omissão duplicadas (antes do mergeCollection), e a fila
  //    corrigida antes de calcular o que está pendente.
  const reconciled = reconcileDefaultLists({
    localLists: local.lists,
    localItems: local.listItems,
    remoteLists,
    remoteDefaultsCreated: !!remoteSettings?.defaultListsCreated,
  });
  remapOutboxLists(userId, reconciled.remap, reconciled.dropped);

  const pending = table => getPendingKeys(userId, table, "id");
  const entries = mergeCollection({ remote: remoteEntries, local: local.entries, ownerIsNull, pendingIds: pending("agenda_entries") });
  const lists = mergeCollection({ remote: remoteLists, local: reconciled.lists, ownerIsNull, pendingIds: pending("lists") });
  const listIds = new Set(lists.merged.map(l => l.id));
  const items = mergeCollection({ remote: remoteItems, local: reconciled.items, ownerIsNull, pendingIds: pending("list_items") });
  // Itens cuja lista já não existe (apagada noutro dispositivo) são descartados.
  const mergedItems = items.merged.filter(i => listIds.has(i.listId));
  const itemsToUpload = items.toUpload.filter(i => listIds.has(i.listId));

  const settingsPending = getPendingKeys(userId, "user_settings", "user_id").size > 0;
  const settings = normalizeSettings(mergeSettings({
    remote: remoteSettings, local: local.settings, ownerIsNull, pending: settingsPending,
  }));

  // 2) O que só existe localmente vai para a fila (listas antes dos itens).
  entries.toUpload.forEach(e => syncEntryUpsert(e, userId));
  lists.toUpload.forEach(l => syncListUpsert(l, userId));
  itemsToUpload.forEach(i => syncListItemUpsert(i, userId));
  // Sem linha remota (primeiro login) ou com a flag das listas por omissão a
  // mudar: a linha de definições é criada/atualizada.
  if (!remoteSettings || settings.defaultListsCreated !== remoteSettings.defaultListsCreated) {
    syncSettingsUpsert(settings, userId);
  }

  return { entries: entries.merged, lists: lists.merged, listItems: mergedItems, settings };
}
