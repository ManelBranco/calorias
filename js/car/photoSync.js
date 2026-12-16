import { supabase } from "../supabase/supabaseClient.js";
import { isSyncSessionArmed } from "../supabase/dataService.js";
import { state, getUserId } from "../state.js";
import { readJSON, writeJSON } from "../storage.js";
import { updateCar } from "./carState.js";
import { getPhoto, putPhoto, deletePhoto, clearPhotos, onPhotoChange } from "./photoStore.js";
import { resizePhoto } from "./photoImage.js";

export { onPhotoChange };

const PENDING_KEY = "calorias-car-photo-pending-v1";
const BUCKET = "car-photos";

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

export async function setCarPhoto(carId, file) {
  const blob = await resizePhoto(file);
  await putPhoto(carId, blob, new Date().toISOString());
  addPending(carId);
  await uploadPendingPhotos();
}

export async function removeCarPhoto(carId) {
  const hadRemote = canUseStorage();
  await deletePhoto(carId);
  dropPending(carId);
  updateCar(carId, { photoVersion: null });
  if (hadRemote) {
    try {
      await supabase.storage.from(BUCKET).remove([photoPath(carId)]);
    } catch (err) {
      console.warn("Não foi possível apagar a foto na cloud:", err?.message);
    }
  }
}

// Para a UI chamar quando um carro é apagado (melhor esforço).
export async function forgetCarPhoto(carId) {
  try {
    await deletePhoto(carId);
    dropPending(carId);
    if (canUseStorage()) {
      await supabase.storage.from(BUCKET).remove([photoPath(carId)]);
    }
  } catch (err) {
    console.warn("Não foi possível limpar a foto do carro:", err?.message);
  }
}

export async function uploadPendingPhotos() {
  if (!canUseStorage()) return;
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
      dropPending(carId);
      updateCar(carId, { photoVersion: local.version });
    } catch (err) {
      console.warn("Envio da foto do carro falhou:", err?.message);
    }
  }
}

export async function downloadMissingPhotos() {
  if (!canUseStorage()) return;
  const pending = getPending();
  for (const car of [...state.car.cars]) {
    if (!car.photoVersion || pending.includes(car.id)) continue;
    try {
      const local = await getPhoto(car.id);
      if (local && local.version === car.photoVersion) continue;
      const { data, error } = await supabase.storage.from(BUCKET).download(photoPath(car.id));
      if (error || !data) throw error || new Error("sem dados");
      await putPhoto(car.id, data, car.photoVersion);
    } catch (err) {
      console.warn("Descarga da foto do carro falhou:", err?.message);
    }
  }
}

export async function clearLocalPhotos() {
  setPending([]);
  await clearPhotos();
}
