// dialogs.js
// Comportamento comum das janelas do Carro (igual ao entryModal): foco preso,
// Escape fecha só a janela de cima, clique fora fecha, foco volta ao botão anterior.

import { isTopmostDialog, anyDialogOpen, trapFocus } from "../agenda/entryModal.js";

export function createDialog(id, { onClose, canClose } = {}) {
  const backdrop = document.querySelector(`#${id}`);
  let lastFocused = null;
  let opened = false;

  function handleKeydown(event) {
    if (!isTopmostDialog(backdrop)) return;
    if (event.key === "Escape") return close();
    if (event.key === "Tab") trapFocus(event, backdrop.querySelector(".modal"));
  }

  // Devolve false se já há outra janela aberta.
  function open(focusTarget) {
    if (anyDialogOpen()) return false;
    lastFocused = document.activeElement;
    opened = true;
    backdrop.classList.add("open");
    backdrop.setAttribute("aria-hidden", "false");
    document.addEventListener("keydown", handleKeydown);
    focusTarget?.focus();
    return true;
  }

  function close() {
    if (!opened) return;
    if (canClose && !canClose()) return;
    opened = false;
    document.removeEventListener("keydown", handleKeydown);
    backdrop.classList.remove("open");
    backdrop.setAttribute("aria-hidden", "true");
    onClose?.();
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
  }

  backdrop.addEventListener("click", event => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelectorAll("[data-dialog-close]").forEach(btn => btn.addEventListener("click", close));

  return { open, close, isOpen: () => opened };
}
