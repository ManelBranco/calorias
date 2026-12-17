import { state, onChange, setProfileField, resetProfile, isValidProfileValue, ACTIVITY_LEVELS, GOALS, MACRO_PLANS } from "./state.js";
import { calculateProfile, calculateMusclePotential } from "./tdee.js";
import { calculateMacroTargets } from "./macro.js";
import { updateSpendingChart, updateWeeklyAverageChart, setSpendingRange } from "./charts.js";
import { numberFormatter, currencyFormatter, formatCalories, parseDecimal, escapeHtml } from "./utils.js";
import { generateShoppingList, calculateDailyCaloriesLast7Days, calculateWeeklyStats } from "./calculations.js";
import { iconHtml } from "./icons.js";

function renderSelectOptions() {
  document.querySelector("#activitySelect").innerHTML = Object.entries(ACTIVITY_LEVELS)
    .map(([key, a]) => `<option value="${key}">${a.label} — ${a.description}</option>`).join("");
}

function renderGoalButtons() {
  document.querySelector("#goalButtons").innerHTML = Object.entries(GOALS)
    .map(([key, goal]) => `<button class="goal-button" type="button" data-goal="${key}"><strong>${goal.label}</strong><small>${goal.description} (${goal.adjustment > 0 ? "+" : ""}${goal.adjustment} kcal)</small></button>`).join("");
  document.querySelector("#macroGoalTabs").innerHTML = Object.entries(GOALS)
    .map(([key, goal]) => `<button class="macro-tab" type="button" data-goal="${key}">${goal.macroLabel}</button>`).join("");
}

function renderProfileForm() {
  document.querySelectorAll("[data-gender]").forEach(b => b.classList.toggle("active", b.dataset.gender === state.profile.gender));
  document.querySelectorAll("[data-goal]").forEach(b => b.classList.toggle("active", b.dataset.goal === state.profile.goal));
  document.querySelectorAll("[data-macro-plan]").forEach(b => b.classList.toggle("active", b.dataset.macroPlan === state.profile.macroPlan));
  // Não reescreve o campo onde o utilizador está a escrever (perdia-se a vírgula de "78,").
  ["age", "weight", "height"].forEach(key => {
    const input = document.querySelector(`#${key}Input`);
    if (input !== document.activeElement) input.value = String(state.profile[key]).replace(".", ",");
  });
  document.querySelector("#activitySelect").value = state.profile.activity;
}

function renderProfileSummary() {
  const profile = calculateProfile(state.profile);
  document.querySelector("#bmrValue").textContent = formatCalories(profile.bmr);
  document.querySelector("#tdeeValue").textContent = formatCalories(profile.tdee);
  document.querySelector("#dailyGoalValue").textContent = formatCalories(profile.dailyGoal);
  document.querySelector("#activityHint").textContent = `${profile.activity.label} · mult ${profile.activity.multiplier}`;
  document.querySelector("#goalHint").textContent = `${profile.goal.label} · ${profile.goal.adjustment > 0 ? "+" : ""}${profile.goal.adjustment} kcal`;

  const potential = calculateMusclePotential(state.profile.height);
  document.querySelector("#potentialFive").textContent = `${numberFormatter.format(Math.round(potential.five))} kg`;
  document.querySelector("#potentialTen").textContent = `${numberFormatter.format(Math.round(potential.ten))} kg`;
  document.querySelector("#potentialFifteen").textContent = `${numberFormatter.format(Math.round(potential.fifteen))} kg`;

  const goalStrong = document.createElement("strong");
  goalStrong.textContent = formatCalories(profile.dailyGoal);
  document.querySelector("#macroExplanation").replaceChildren("Baseado no teu objetivo de ", goalStrong, ".");

  document.querySelector("#macroPlanGrid").innerHTML = Object.entries(MACRO_PLANS).map(([key, plan]) => {
    const m = calculateMacroTargets(profile.dailyGoal, key);
    return `<button class="macro-plan-card ${key === state.profile.macroPlan ? "active" : ""}" type="button" data-macro-plan="${key}"><span class="macro-badge">${plan.shortLabel}</span><div class="macro-row"><div><strong>${numberFormatter.format(Math.round(m.protein))}g</strong><span>proteína</span></div></div><div class="macro-row"><div><strong>${numberFormatter.format(Math.round(m.fat))}g</strong><span>gordura</span></div></div><div class="macro-row"><div><strong>${numberFormatter.format(Math.round(m.carbs))}g</strong><span>hidratos</span></div></div></button>`;
  }).join("");
}

function renderShoppingList() {
  const container = document.querySelector("#shoppingListContainer");

  // Previsão com base no que consumiste nos 7 dias até ao dia aberto no diário.
  const { weeklyItems } = calculateWeeklyStats(state.items, state.currentDate);
  const list = generateShoppingList(weeklyItems, state.favorites).filter(item => item.weeklyCost > 0);

  if (list.length === 0) {
    container.innerHTML = "<p class='empty-state'>Marca alimentos como favoritos (estrela) e regista-os no diário para veres aqui uma previsão de compras.</p>";
    return;
  }

  const totalCost = list.reduce((sum, item) => sum + item.weeklyCost, 0);
  const rows = list.map(item => `
        <tr>
          <td data-label="Alimento"><strong>${iconHtml("star", "icon-fav")}${escapeHtml(item.name)}</strong></td>
          <td data-label="Qtd. Necessária">${Math.round(item.weeklyQuantity)} g/ml</td>
          <td data-label="Custo Estimado">${currencyFormatter.format(item.weeklyCost)}</td>
        </tr>`).join("");

  container.innerHTML = `
    <div class="shopping-table-wrap">
      <table class="shopping-table">
        <thead>
          <tr><th>Alimento</th><th>Qtd. Necessária</th><th>Custo Estimado</th></tr>
        </thead>
        <tbody>${rows}
        </tbody>
        <tfoot>
          <tr><th colspan="2">Total Estimado para 7 dias:</th><th>${currencyFormatter.format(totalCost)}</th></tr>
        </tfoot>
      </table>
    </div>`;
}

function render() {
  renderProfileForm();
  renderProfileSummary();
  updateSpendingChart(state.items);
  updateWeeklyAverageChart(calculateDailyCaloriesLast7Days(state.items, state.currentDate));
  renderShoppingList();
}

function bindEvents() {
  ["age", "weight", "height"].forEach(key => {
    const input = document.querySelector(`#${key}Input`);
    // Valores incompletos ou impossíveis (ex.: campo vazio, idade 0) são ignorados enquanto se escreve.
    input.addEventListener("input", e => {
      const value = parseDecimal(e.target.value, NaN);
      const valid = isValidProfileValue(key, value);
      input.setAttribute("aria-invalid", String(!valid));
      if (valid) setProfileField(key, value);
    });
    // Ao sair do campo, mostra outra vez o valor guardado.
    input.addEventListener("blur", () => {
      input.removeAttribute("aria-invalid");
      input.value = String(state.profile[key]).replace(".", ",");
    });
  });
  document.querySelector("#activitySelect").addEventListener("change", e => setProfileField("activity", e.target.value));
  document.querySelector("#resetProfileButton").addEventListener("click", () => resetProfile());

  document.addEventListener("click", e => {
    const genderBtn = e.target.closest("[data-gender]");
    if (genderBtn) setProfileField("gender", genderBtn.dataset.gender);
    const goalBtn = e.target.closest("[data-goal]");
    if (goalBtn) setProfileField("goal", goalBtn.dataset.goal);
    const macroPlanBtn = e.target.closest("[data-macro-plan]");
    if (macroPlanBtn) setProfileField("macroPlan", macroPlanBtn.dataset.macroPlan);
  });
  document.querySelector("#spendingTimeRange")?.addEventListener("click", e => {
    const btn = e.target.closest(".segment");
    if (!btn) return;

    document.querySelectorAll("#spendingTimeRange .segment").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");

    setSpendingRange(Number(btn.dataset.range));
    updateSpendingChart(state.items);
  });
}

export function init() {
  renderSelectOptions();
  renderGoalButtons();
  bindEvents();
  render();
  onChange(render);
}

