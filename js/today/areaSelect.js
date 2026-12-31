// areaSelect.js
// Nome de uma área e a lista para a escolher (formulários da Agenda e dos hábitos).

import { state } from "../state.js";
import { t } from "../i18n.js";
import { defaultAreaName, guessArea, NO_AREA } from "./areasModel.js";

export const areaName = area => area.name ?? t(defaultAreaName(area.id));
export const areaById = id => state.agenda.settings.areas.find(a => a.id === id) ?? null;

// Sem escolha ("" = null), a área vem do nome e muda enquanto se escreve.
function autoLabel(title) {
  const guess = areaById(guessArea(title));
  return guess ? t("Pelo nome: {0}", areaName(guess)) : t("Pelo nome");
}

export function fillAreaSelect(select, value, titleInput) {
  const option = (v, text) => Object.assign(document.createElement("option"), { value: v, textContent: text });
  select.replaceChildren(
    option("", autoLabel(titleInput.value)),
    ...state.agenda.settings.areas.map(a => option(a.id, areaName(a))),
    option(NO_AREA, t("Nenhuma")),
  );
  select.value = value ?? "";
  titleInput.oninput = () => { select.options[0].textContent = autoLabel(titleInput.value); };
}
