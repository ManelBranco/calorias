import { supabase } from "../supabase/supabaseClient.js";
import { isSyncSessionArmed } from "../supabase/dataService.js";
import { state, getUserId } from "../state.js";
import { readJSON, writeJSON } from "../storage.js";
import { updateCar } from "./carState.js";
import { normalizePhotoSettings } from "./carModel.js";
import { getPhoto, putPhoto, deletePhoto, clearPhotos, listPhotoIds, onPhotoChange } from "./photoStore.js";
import { resizePhoto } from "./photoImage.js";

export { onPhotoChange };

const PENDING_KEY = "calorias-car-photo-pending-v1";
const DELETES_KEY = "calorias-car-photo-deletes-v1";
const BUCKET = "car-photos";

// Apagamentos remotos por fazer: { userId, carId }. Sobrevivem a offline e a sessões não armadas.
function getDeletes() {
  const list = readJSON(DELETES_KEY);
  return Array.isArray(list)
    ? list.filter((e) => e && typeof e.userId === "string" && typeof e.carId === "string")
    : [];
}
function setDeletes(list) {
  writeJSON(DELETES_KEY, list);
}
function queueDelete(carId) {
  const userId = getUserId();
  if (!userId) return;
  const list = getDeletes();
  if (!list.some((e) => e.userId === userId && e.carId === carId)) {
    setDeletes([...list, { userId, carId }]);
  }
}

// Geração: sobe ao limpar; trabalho em curso com geração antiga não escreve nada.
let generation = 0;

function getPending() {
  const list = readJSON(PENDING_KEY);
  return Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
}
function setPending(list) {
  writeJSON(PENDING_KEY, [...new Set(list)]);
}
function addPending(carId) {
  setPending([...getPending(), carId]);
}
function dropPending(carId) {
  setPending(getPending().filter((id) => id !== carId));
}

function canUseStorage() {
  const userId = getUserId();
  return !!userId && isSyncSessionArmed(userId) && navigator.onLine !== false;
}

// userId = utilizador com sessão (nunca ownerId): é o que a política RLS verifica.
function photoPath(carId) {
  return `${getUserId()}/${carId}.jpg`;
}

function carExists(carId) {
  return state.car.cars.some((c) => c.id === carId);
}

// Todo o trabalho de fotos corre em série (evita corridas entre envio, descarga e escolha de nova foto).
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

export async function setCarPhoto(carId, file, photoSettings) {
  const blob = await resizePhoto(file);
  const gen = generation;
  await serial(async () => {
    if (gen !== generation) return;
    if (photoSettings) updateCar(carId, { photoSettings: normalizePhotoSettings(photoSettings) });
    await putPhoto(carId, blob, new Date().toISOString());
    const saved = await getPhoto(carId);
    if (!saved) throw new Error("Não foi possível guardar a foto neste dispositivo.");
    if (gen !== generation) return;
    addPending(carId);
  });
  // O envio corre em segundo plano: guardar não espera pela rede.
  uploadPendingPhotos().catch((err) => console.warn("Envio da foto do carro falhou:", err?.message));
}

export function removeCarPhoto(carId) {
  return serial(() => removeCarPhotoNow(carId));
}

async function removeCarPhotoNow(carId) {
  queueDelete(carId);
  await deletePhoto(carId);
  dropPending(carId);
  updateCar(carId, { photoVersion: null });
  await processDeletes();
}

// Para a UI chamar quando um carro é apagado (melhor esforço).
export function forgetCarPhoto(carId) {
  return serial(() => forgetCarPhotoNow(carId));
}

async function forgetCarPhotoNow(carId) {
  try {
    queueDelete(carId);
    await deletePhoto(carId);
    dropPending(carId);
    await processDeletes();
  } catch (err) {
    console.warn("Não foi possível limpar a foto do carro:", err?.message);
  }
}

// Só apaga entradas do utilizador atual; uma entrada sai da lista quando o remove tem sucesso
// (ou quando o carro já tem uma foto nova, que não se pode apagar).
async function processDeletes() {
  if (!canUseStorage()) return;
  const userId = getUserId();
  for (const entry of getDeletes()) {
    if (entry.userId !== userId) continue;
    const car = state.car.cars.find((c) => c.id === entry.carId);
    if (car && car.photoVersion) {
      setDeletes(getDeletes().filter((e) => !(e.userId === userId && e.carId === entry.carId)));
      continue;
    }
    try {
      const { error } = await supabase.storage.from(BUCKET).remove([`${userId}/${entry.carId}.jpg`]);
      if (error) throw error;
      setDeletes(getDeletes().filter((e) => !(e.userId === userId && e.carId === entry.carId)));
    } catch (err) {
      console.warn("Não foi possível apagar a foto na cloud:", err?.message);
    }
  }
}

export function uploadPendingPhotos() {
  return serial(uploadPendingNow);
}

async function uploadPendingNow() {
  if (!canUseStorage()) return;
  const gen = generation;
  await processDeletes();
  for (const carId of getPending()) {
    if (!carExists(carId)) {
      dropPending(carId);
      continue;
    }
    try {
      const local = await getPhoto(carId);
      if (!local) {
        dropPending(carId);
        continue;
      }
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(photoPath(carId), local.blob, { upsert: true, contentType: "image/jpeg" });
      if (error) throw error;
      if (gen !== generation) return;
      // Só fecha se a foto local continua a ser a que foi enviada; senão fica pendente.
      const now = await getPhoto(carId);
      if (now && now.version === local.version) {
        dropPending(carId);
        updateCar(carId, { photoVersion: local.version });
      }
    } catch (err) {
      console.warn("Envio da foto do carro falhou:", err?.message);
    }
  }
}

export function downloadMissingPhotos() {
  return serial(downloadMissingNow);
}

async function downloadMissingNow() {
  if (!canUseStorage()) return;
  const gen = generation;
  const pending = getPending();
  for (const car of [...state.car.cars]) {
    if (!car.photoVersion || pending.includes(car.id)) continue;
    try {
      const local = await getPhoto(car.id);
      if (local && local.version === car.photoVersion) continue;
      const { data, error } = await supabase.storage.from(BUCKET).download(photoPath(car.id));
      if (error || !data) throw error || new Error("sem dados");
      // Reconfirma: entretanto pode ter sido escolhida uma foto nova neste dispositivo.
      if (getPending().includes(car.id)) continue;
      const again = await getPhoto(car.id);
      if (again && again.version === car.photoVersion) continue;
      if (!carExists(car.id)) continue;
      if (gen !== generation) return;
      await putPhoto(car.id, data, car.photoVersion);
    } catch (err) {
      console.warn("Descarga da foto do carro falhou:", err?.message);
    }
  }
  // Fotos locais de carros que já não existem (só se o estado é desta conta).
  if (gen !== generation || state.ownerId !== getUserId()) return;
  try {
    for (const id of await listPhotoIds()) {
      if (!carExists(id)) await deletePhoto(id);
    }
  } catch (err) {
    console.warn("Limpeza de fotos locais falhou:", err?.message);
  }
}

// Limpa já, fora da fila: um envio preso não pode bloquear o fim de sessão.
export function clearLocalPhotos() {
  generation++;
  setPending([]);
  setDeletes([]);
  return clearPhotos();
}
