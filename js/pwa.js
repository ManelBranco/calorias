// Registo do service worker e aviso de nova versão.
import { showToast } from "./utils.js";

export function initPwa() {
  if (!("serviceWorker" in navigator)) return;

  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  let userAsked = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading || !(userAsked || hadController)) return;
    reloading = true;
    window.location.reload();
  });

  const offerUpdate = waiting => {
    showToast("Nova versão disponível.", {
      actionLabel: "Atualizar",
      onAction: () => {
        userAsked = true;
        waiting.postMessage("skipWaiting");
      }
    });
  };

  navigator.serviceWorker
    .register("./sw.js")
    .then(registration => {
      if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) offerUpdate(worker);
        });
      });
    })
    .catch(() => console.warn("Não foi possível registar o service worker."));
}
