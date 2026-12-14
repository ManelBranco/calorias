// Regras puras (sem imports) sobre a fila de mutações; o dataService.js liga-as.

// Depois do reconcileDefaultLists (login): as listas locais duplicadas foram
// trocadas pelas remotas (remap { idLocal: idRemoto }) ou removidas (dropped).
// As mutações dessas listas saem da fila e os itens passam a apontar para a
// lista remota, para nunca enviar uma segunda "Compras" nem um list_id órfão.
// Mutações de outras contas ficam intactas. Devolve uma fila nova.
export function remapQueue(queue, userId, remap, dropped) {
  const remapped = remap || {};
  const droppedIds = new Set(dropped || []);
  const has = id => Object.hasOwn(remapped, id);
  return (Array.isArray(queue) ? queue : []).flatMap(m => {
    if (m.userId !== userId) return [m];
    if (m.table === "lists" && (has(m.payload.id) || droppedIds.has(m.payload.id))) return [];
    if (m.table === "list_items") {
      if (droppedIds.has(m.payload.list_id)) return [];
      if (has(m.payload.list_id)) return [{ ...m, payload: { ...m.payload, list_id: remapped[m.payload.list_id] } }];
    }
    return [m];
  });
}
