// dialogs.js
// Comportamento comum das janelas do Carro (igual ao entryModal): foco preso,
// Escape fecha só a janela de cima, clique fora fecha, foco volta ao botão anterior.

import { isTopmostDialog, anyDialogOpen, trapFocus } from "../agenda/entryModal.js";

export function createDialog(id, { onClose, canClose, fallbackFocus } = {}) {
  const backdrop = document.querySelector(`#${id}`);
  let lastFocused = null;
  let opened = false;
  let lastKey = null;

  function handleKeydown(event) {
    if (!isTopmostDialog(backdrop)) return;
    if (event.key === "Escape") return close();
    if (event.key === "Tab") trapFocus(event, backdrop.querySelector(".modal"));
  }

  // Devolve false se já há outra janela aberta.
  function open(focusTarget) {
    if (anyDialogOpen()) return false;
    lastFocused = document.activeElement;
    lastKey = lastFocused?.dataset?.key ?? null;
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
    // O ecrã por baixo pode ter sido reconstruído (o botão antigo já não está no documento).
    let target = lastFocused;
    if (!target || !target.isConnected) {
      target = (lastKey && document.querySelector(`[data-key="${CSS.escape(lastKey)}"]`))
        || (fallbackFocus && document.querySelector(fallbackFocus));
    }
    if (target && typeof target.focus === "function") target.focus();
  }

  backdrop.addEventListener("click", event => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelectorAll("[data-dialog-close]").forEach(btn => btn.addEventListener("click", close));

  return { open, close, isOpen: () => opened };
}
