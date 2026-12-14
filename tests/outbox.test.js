process.env.TZ = "Europe/Lisbon";
import test from "node:test";
import assert from "node:assert/strict";

const { remapQueue } = await import("../js/sync/outbox.js");

const U = "user-a";
const m = (id, table, operation, payload, userId = U) => ({ id, userId, table, operation, payload });
const remap = { "local-compras": "remote-compras" };
const dropped = ["local-nao"];

test("upsert de lista remapeada sai da fila", () => {
  const q = [m("1", "lists", "upsert", { id: "local-compras", name: "Compras" })];
  assert.deepEqual(remapQueue(q, U, remap, dropped), []);
});

test("mutação de lista removida (dropped) sai da fila", () => {
  const q = [m("1", "lists", "upsert", { id: "local-nao" }), m("2", "lists", "delete", { id: "local-nao" })];
  assert.deepEqual(remapQueue(q, U, remap, dropped), []);
});

test("item de lista removida sai da fila", () => {
  const q = [m("1", "list_items", "upsert", { id: "i1", list_id: "local-nao", text: "x" })];
  assert.deepEqual(remapQueue(q, U, remap, dropped), []);
});

test("item de lista remapeada passa a apontar para a remota", () => {
  const q = [m("1", "list_items", "upsert", { id: "i1", list_id: "local-compras", text: "pão" })];
  const out = remapQueue(q, U, remap, dropped);
  assert.equal(out.length, 1);
  assert.equal(out[0].payload.list_id, "remote-compras");
  assert.equal(out[0].payload.text, "pão");
  assert.equal(q[0].payload.list_id, "local-compras"); // não muta a entrada
});

test("apagar item ({ id }) fica intacto", () => {
  const q = [m("1", "list_items", "delete", { id: "local-compras" })];
  assert.deepEqual(remapQueue(q, U, remap, dropped), q);
});

test("mutações de outra conta ficam intactas", () => {
  const q = [
    m("1", "lists", "upsert", { id: "local-compras" }, "user-b"),
    m("2", "list_items", "upsert", { id: "i1", list_id: "local-nao" }, "user-b"),
    m("3", "list_items", "upsert", { id: "i2", list_id: "local-compras" }, "user-b"),
  ];
  assert.deepEqual(remapQueue(q, U, remap, dropped), q);
});

test("outras tabelas e listas não envolvidas ficam intactas", () => {
  const q = [
    m("1", "items", "upsert", { id: "local-compras" }),
    m("2", "lists", "upsert", { id: "outra" }),
    m("3", "list_items", "upsert", { id: "i3", list_id: "outra" }),
  ];
  assert.deepEqual(remapQueue(q, U, remap, dropped), q);
});
