// Foto do carro guardada localmente (IndexedDB). A matrícula e a foto nunca saem daqui
// a não ser para o Supabase do utilizador (ver photoSync.js).
const DB_NAME = "calorias-car-photos";
const STORE = "photos";

const listeners = new Set();

export function onPhotoChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(carId) {
  for (const l of [...listeners]) {
    try {
      l(carId);
    } catch (err) {
      console.warn("Listener de foto falhou:", err?.message);
    }
  }
}

let dbPromise = null;
function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req && req.result !== undefined ? req.result : null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getPhoto(carId) {
  const value = await run("readonly", (s) => s.get(carId));
  return value && value.blob ? value : null;
}

export async function putPhoto(carId, blob, version) {
  await run("readwrite", (s) => s.put({ blob, version }, carId));
  notify(carId);
}

export async function deletePhoto(carId) {
  await run("readwrite", (s) => s.delete(carId));
  notify(carId);
}

export async function listPhotoIds() {
  const keys = await run("readonly", (s) => s.getAllKeys());
  return Array.isArray(keys) ? keys.filter((k) => typeof k === "string") : [];
}

export async function clearPhotos() {
  await run("readwrite", (s) => s.clear());
  notify(null);
}
