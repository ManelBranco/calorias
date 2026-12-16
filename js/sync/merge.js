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

/**
 * Listas por omissão criadas em dispositivos diferentes: evita duplicados.
 * DEVE correr antes do mergeCollection das listas e dos list_items; senão a
 * lista local duplicada seria enviada e bateria na restrição única do slug.
 * O chamador tem de reescrever/limpar as mutações na fila (outbox):
 * - remap { [idLocal]: idRemoto }: reescrever listId (e ids de lista) pendentes;
 * - dropped [idLocal]: listas removidas sem equivalente remoto (sem remapeadas);
 *   apagar da fila as mutações dessas listas.
 * Devolve { lists, items, remap, dropped } sem mutar as entradas.
 */
export function reconcileDefaultLists({ localLists, localItems, remoteLists, remoteDefaultsCreated }) {
  const remoteIds = new Set(remoteLists.map(l => l.id));
  const remap = new Map(); // id local -> id remoto
  const dropped = new Set(); // removidas sem equivalente remoto
  const twins = new Map(); // id local -> lista remota equivalente

  for (const l of localLists) {
    if (!l.slug || remoteIds.has(l.id)) continue;
    const twin = remoteLists.find(r => r.slug === l.slug);
    if (twin) {
      remap.set(l.id, twin.id);
      twins.set(l.id, twin);
    } else if (remoteDefaultsCreated && !localItems.some(i => i.listId === l.id)) {
      dropped.add(l.id); // apagada noutro dispositivo
    }
  }

  return {
    remap: Object.fromEntries(remap),
    dropped: [...dropped],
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

// Carro: carros, abastecimentos e despesas. Filhos cujo carro já não existe no
// resultado (apagado noutro dispositivo) são descartados, também do envio.
export function mergeCarData({ remote, local, ownerIsNull, pending }) {
  const cars = mergeCollection({ remote: remote.cars, local: local.cars, ownerIsNull, pendingIds: pending.cars });
  const carIds = new Set(cars.merged.map(c => c.id));
  const alive = x => carIds.has(x.carId);
  const refuels = mergeCollection({ remote: remote.refuels, local: local.refuels, ownerIsNull, pendingIds: pending.refuels });
  const expenses = mergeCollection({ remote: remote.expenses, local: local.expenses, ownerIsNull, pendingIds: pending.expenses });
  return {
    cars: cars.merged,
    refuels: refuels.merged.filter(alive),
    expenses: expenses.merged.filter(alive),
    toUpload: {
      cars: cars.toUpload,
      refuels: refuels.toUpload.filter(alive),
      expenses: expenses.toUpload.filter(alive),
    },
  };
}

// Dinheiro: movimentos, orçamentos (chave: category) e objetivos.
// Sem dependências entre as três coleções.
export function mergeMoneyData({ remote, local, ownerIsNull, pending }) {
  const merge = (name, key) => mergeCollection({
    remote: remote[name], local: local[name], ownerIsNull, pendingIds: pending[name], key,
  });
  const transactions = merge("transactions", "id");
  const budgets = merge("budgets", "category");
  const goals = merge("goals", "id");
  return {
    transactions: transactions.merged,
    budgets: budgets.merged,
    goals: goals.merged,
    toUpload: { transactions: transactions.toUpload, budgets: budgets.toUpload, goals: goals.toUpload },
  };
}
