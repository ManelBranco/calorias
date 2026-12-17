process.env.TZ = "Europe/Lisbon";
import test from "node:test";
import assert from "node:assert/strict";

const { mergeCollection, reconcileDefaultLists, mergeSettings, mergeCarData, mergeMoneyData } = await import("../js/sync/merge.js");

test("mergeCollection ownerIsNull: local não remoto é enviado e fica no merge", () => {
  const remote = [{ id: "a", v: "r" }];
  const local = [{ id: "a", v: "l" }, { id: "b", v: "l" }];
  const { merged, toUpload } = mergeCollection({ remote, local, ownerIsNull: true, pendingIds: new Set() });
  assert.deepEqual(merged, [{ id: "a", v: "r" }, { id: "b", v: "l" }]);
  assert.deepEqual(toUpload, [{ id: "b", v: "l" }]);
});

test("mergeCollection mesma conta: apagado remotamente desaparece", () => {
  const { merged, toUpload } = mergeCollection({
    remote: [{ id: "a" }], local: [{ id: "a" }, { id: "b" }], ownerIsNull: false, pendingIds: new Set(),
  });
  assert.deepEqual(merged, [{ id: "a" }]);
  assert.deepEqual(toUpload, []);
});

test("mergeCollection mesma conta: pendente local ganha (e apagar local pendente remove)", () => {
  const remote = [{ id: "a", v: "r" }, { id: "c", v: "r" }];
  const local = [{ id: "a", v: "l" }, { id: "d", v: "l" }];
  const { merged, toUpload } = mergeCollection({ remote, local, ownerIsNull: false, pendingIds: new Set(["a", "c", "d"]) });
  assert.deepEqual(merged, [{ id: "a", v: "l" }, { id: "d", v: "l" }]);
  assert.deepEqual(toUpload, []);
});

test("mergeCollection: chave personalizada e entradas não mutadas", () => {
  const remote = [{ date: "1" }];
  const local = [{ date: "2" }];
  const { merged } = mergeCollection({ remote, local, ownerIsNull: true, pendingIds: new Set(), key: "date" });
  assert.equal(merged.length, 2);
  assert.deepEqual(remote, [{ date: "1" }]);
});

test("reconcileDefaultLists: Compras local duplicada junta-se à remota", () => {
  const input = {
    localLists: [{ id: "L1", name: "Compras", slug: "compras", position: 0 }],
    localItems: [
      { id: "i1", listId: "L1", text: "pão", done: false, position: 0 },
      { id: "i2", listId: "L1", text: "leite", done: false, position: 1 },
    ],
    remoteLists: [{ id: "R1", name: "Compras", slug: "compras", position: 0 }],
    remoteDefaultsCreated: true,
  };
  const snapshot = structuredClone(input);
  const { lists, items, remap, dropped } = reconcileDefaultLists(input);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(remap, { L1: "R1" });
  assert.deepEqual(dropped, []);
  assert.deepEqual(lists.map(l => l.id), ["R1"]);
  assert.deepEqual(items.map(i => i.listId), ["R1", "R1"]);
});

test("reconcileDefaultLists: lista vazia apagada noutro lado é removida", () => {
  const { lists, remap, dropped } = reconcileDefaultLists({
    localLists: [{ id: "L2", name: "Não esquecer", slug: "nao_esquecer", position: 1 }],
    localItems: [],
    remoteLists: [],
    remoteDefaultsCreated: true,
  });
  assert.deepEqual(lists, []);
  assert.deepEqual(remap, {});
  assert.deepEqual(dropped, ["L2"]);
});

test("reconcileDefaultLists: a mesma com itens é mantida", () => {
  const localItems = [{ id: "i1", listId: "L2", text: "x", done: false, position: 0 }];
  const { lists, items } = reconcileDefaultLists({
    localLists: [{ id: "L2", name: "Não esquecer", slug: "nao_esquecer", position: 1 }],
    localItems,
    remoteLists: [],
    remoteDefaultsCreated: true,
  });
  assert.deepEqual(lists.map(l => l.id), ["L2"]);
  assert.deepEqual(items, localItems);
});

test("reconcileDefaultLists: sem remoteDefaultsCreated mantém; sem slug nunca toca", () => {
  const localLists = [
    { id: "L2", name: "Não esquecer", slug: "nao_esquecer", position: 1 },
    { id: "L3", name: "Minha", slug: null, position: 2 },
  ];
  const a = reconcileDefaultLists({ localLists, localItems: [], remoteLists: [], remoteDefaultsCreated: false });
  assert.deepEqual(a.lists.map(l => l.id), ["L2", "L3"]);
  const b = reconcileDefaultLists({
    localLists, localItems: [],
    remoteLists: [{ id: "R9", name: "Minha", slug: null, position: 0 }],
    remoteDefaultsCreated: true,
  });
  assert.ok(b.lists.some(l => l.id === "L3"));
});

const S = (o) => ({ sleepMinutes: 480, prepMinutes: 60, freeDayBedtime: null, defaultListsCreated: false, hasTimetable: false, ...o });

test("mergeSettings: remoto ganha, hasTimetable fica local", () => {
  const r = mergeSettings({ remote: S({ sleepMinutes: 420, hasTimetable: false }), local: S({ sleepMinutes: 540, hasTimetable: true }), ownerIsNull: false, pending: false });
  assert.equal(r.sleepMinutes, 420);
  assert.equal(r.hasTimetable, true);
});

test("mergeSettings: pending mantém local; flag é OR; remoto nulo → local", () => {
  const p = mergeSettings({ remote: S({ sleepMinutes: 420, defaultListsCreated: true }), local: S({ sleepMinutes: 540 }), ownerIsNull: false, pending: true });
  assert.equal(p.sleepMinutes, 540);
  assert.equal(p.defaultListsCreated, true);
  const local = S({ prepMinutes: 30 });
  const n = mergeSettings({ remote: null, local, ownerIsNull: true, pending: false });
  assert.deepEqual(n, local);
  assert.notEqual(n, local);
});

const noPending = () => ({ cars: new Set(), refuels: new Set(), expenses: new Set() });
const emptyRemote = () => ({ cars: [], refuels: [], expenses: [] });

test("mergeCarData ownerIsNull: carro e abastecimento locais vão para a fila", () => {
  const local = { cars: [{ id: "c1" }], refuels: [{ id: "r1", carId: "c1" }], expenses: [] };
  const out = mergeCarData({ remote: emptyRemote(), local, ownerIsNull: true, pending: noPending() });
  assert.deepEqual(out.cars, [{ id: "c1" }]);
  assert.deepEqual(out.refuels, [{ id: "r1", carId: "c1" }]);
  assert.deepEqual(out.toUpload.cars, [{ id: "c1" }]);
  assert.deepEqual(out.toUpload.refuels, [{ id: "r1", carId: "c1" }]);
  assert.deepEqual(out.toUpload.expenses, []);
});

test("mergeCarData mesma conta: carro apagado noutro dispositivo descarta filhos", () => {
  const local = {
    cars: [{ id: "c1" }],
    refuels: [{ id: "r1", carId: "c1" }],
    expenses: [{ id: "e1", carId: "c1" }],
  };
  const out = mergeCarData({ remote: emptyRemote(), local, ownerIsNull: false, pending: noPending() });
  assert.deepEqual(out.cars, []);
  assert.deepEqual(out.refuels, []);
  assert.deepEqual(out.expenses, []);
  assert.deepEqual(out.toUpload, { cars: [], refuels: [], expenses: [] });
});

test("mergeCarData mesma conta: abastecimento pendente de carro remoto fica", () => {
  const remote = { cars: [{ id: "c1" }], refuels: [], expenses: [] };
  const local = { cars: [{ id: "c1" }], refuels: [{ id: "r2", carId: "c1" }], expenses: [] };
  const pending = { ...noPending(), refuels: new Set(["r2"]) };
  const out = mergeCarData({ remote, local, ownerIsNull: false, pending });
  assert.deepEqual(out.refuels, [{ id: "r2", carId: "c1" }]);
});

test("mergeCarData ownerIsNull: filhos de carro inexistente não sobem", () => {
  const local = { cars: [], refuels: [{ id: "r1", carId: "x" }], expenses: [{ id: "e1", carId: "x" }] };
  const out = mergeCarData({ remote: emptyRemote(), local, ownerIsNull: true, pending: noPending() });
  assert.deepEqual(out.toUpload, { cars: [], refuels: [], expenses: [] });
  assert.deepEqual(out.refuels, []);
});

const noMoneyPending = () => ({ transactions: new Set(), budgets: new Set(), goals: new Set() });

test("mergeMoneyData: orçamento local pendente vence o remoto (chave category)", () => {
  const remote = { transactions: [], budgets: [{ category: "lazer", limit: 100 }], goals: [] };
  const local = { transactions: [], budgets: [{ category: "lazer", limit: 150 }], goals: [] };
  const pending = { ...noMoneyPending(), budgets: new Set(["lazer"]) };
  const out = mergeMoneyData({ remote, local, ownerIsNull: false, pending });
  assert.deepEqual(out.budgets, [{ category: "lazer", limit: 150 }]);
});

test("mergeMoneyData: orçamento remoto apagado desaparece se não está pendente", () => {
  const remote = { transactions: [], budgets: [], goals: [] };
  const local = { transactions: [], budgets: [{ category: "lazer", limit: 150 }], goals: [{ id: "g1" }] };
  const out = mergeMoneyData({ remote, local, ownerIsNull: false, pending: noMoneyPending() });
  assert.deepEqual(out.budgets, []);
  assert.deepEqual(out.goals, []);
  assert.deepEqual(out.toUpload, { transactions: [], budgets: [], goals: [] });
});

test("mergeMoneyData ownerIsNull: o que só existe localmente vai para a fila", () => {
  const local = { transactions: [{ id: "t1" }], budgets: [{ category: "casa", limit: 5 }], goals: [{ id: "g1" }] };
  const remote = { transactions: [], budgets: [{ category: "casa", limit: 9 }], goals: [] };
  const out = mergeMoneyData({ remote, local, ownerIsNull: true, pending: noMoneyPending() });
  assert.deepEqual(out.budgets, [{ category: "casa", limit: 9 }]);
  assert.deepEqual(out.toUpload.transactions, [{ id: "t1" }]);
  assert.deepEqual(out.toUpload.budgets, []);
  assert.deepEqual(out.toUpload.goals, [{ id: "g1" }]);
});
