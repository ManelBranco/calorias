process.env.TZ = "Europe/Lisbon";
import test from "node:test";
import assert from "node:assert/strict";

const { mergeCollection, reconcileDefaultLists, mergeSettings } = await import("../js/sync/merge.js");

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
