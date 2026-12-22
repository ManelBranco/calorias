// langUI.js
// Ecrã da língua: o primeiro passo numa instalação nova, e o botão do topo.
// Mudar de língua recarrega a app (todo o texto é preparado no arranque).

import { lang, setLang, LANGS } from "./i18n.js";

const $ = selector => document.querySelector(selector);
// O título aparece logo na língua de cada botão tocado.
const TITLES = { pt: "Escolhe a língua", en: "Choose your language", es: "Elige tu idioma" };
const NEXT = { pt: "Continuar", en: "Continue", es: "Continuar" };
let picked = lang;

function render() {
  document.querySelectorAll("#langChoices [data-lang]").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === picked));
  });
  $("#langTitle").textContent = TITLES[picked];
  $("#langContinue").textContent = NEXT[picked];
}

// Mostra o ecrã; resolve quando a pessoa continua na mesma língua.
export function askLang() {
  picked = lang;
  const screen = $("#langScreen");
  const shell = $("#appShell");
  const auth = $("#authScreen");
  const was = { shell: shell.hidden, auth: auth.hidden };
  shell.hidden = true;
  auth.hidden = true;
  screen.hidden = false;
  render();
  $("#langTitle").focus();
  return new Promise(resolve => {
    $("#langChoices").onclick = e => {
      const btn = e.target.closest("[data-lang]");
      if (!btn || !LANGS.includes(btn.dataset.lang)) return;
      picked = btn.dataset.lang;
      render();
    };
    $("#langContinue").onclick = () => {
      setLang(picked);
      if (picked !== lang) {
        window.location.reload();
        return;
      }
      screen.hidden = true;
      shell.hidden = was.shell;
      auth.hidden = was.auth;
      resolve();
    };
  });
}

export function init() {
  const chip = $("#langChip");
  chip.textContent = lang.toUpperCase();
  chip.addEventListener("click", () => askLang());
}
