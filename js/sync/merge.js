// Regras de merge puras (sem imports) usadas no login; o state.js liga-as.

// Mesma regra que mergeRemoteState aplica aos alimentos.
// ownerIsNull: remoto + locais que o remoto não tem (a enviar).
// Mesma conta: remoto manda, exceto ids com alterações pendentes (versão local;
// se não existe localmente, foi apagado localmente).
export function mergeCollection({ remote, local, ownerIsNull, pendingIds, key = "id" }) {
  if (ownerIsNull) {
    const remoteKeys = new Set(remote.map(r => r[key]));
    const toUpload = local.filter(l => !remoteKeys.has(l[key]));
    return { merged: [...remote, ...toUpload], toUpload };
  }
  return {
    merged: [
      ...remote.filter(r => !pendingIds.has(r[key])),
      ...local.filter(l => pendingIds.has(l[key])),
    ],
    toUpload: [],
  };
}

// Listas por omissão criadas em dispositivos diferentes: evita duplicados.
export function reconcileDefaultLists({ localLists, localItems, remoteLists, remoteDefaultsCreated }) {
  const remoteIds = new Set(remoteLists.map(l => l.id));
  const remap = new Map(); // id local -> id remoto
  const dropped = new Set();
  const twins = new Map(); // id local -> lista remota equivalente

  for (const l of localLists) {
    if (!l.slug || remoteIds.has(l.id)) continue;
    const twin = remoteLists.find(r => r.slug === l.slug);
    if (twin) {
      remap.set(l.id, twin.id);
      twins.set(l.id, twin);
      dropped.add(l.id);
    } else if (remoteDefaultsCreated && !localItems.some(i => i.listId === l.id)) {
      dropped.add(l.id); // apagada noutro dispositivo
    }
  }

  return {
    // A lista local duplicada é substituída pela remota (o mergeCollection que
    // se segue junta-as por id sem duplicar).
    lists: localLists.flatMap(l => {
      if (twins.has(l.id)) return !localLists.some(o => o.id === twins.get(l.id).id) ? [{ ...twins.get(l.id) }] : [];
      return dropped.has(l.id) ? [] : [{ ...l }];
    }),
    items: localItems.map(i => (remap.has(i.listId) ? { ...i, listId: remap.get(i.listId) } : { ...i })),
  };
}

// Remoto ganha salvo alterações pendentes; defaultListsCreated é um OR;
// hasTimetable é só do cliente e fica sempre o valor local.
export function mergeSettings({ remote, local, ownerIsNull, pending }) {
  if (!remote) return { ...local };
  const base = pending ? local : remote;
  return {
    ...base,
    defaultListsCreated: !!(remote.defaultListsCreated || local.defaultListsCreated),
    hasTimetable: local.hasTimetable,
  };
}
