import test from "node:test";
import assert from "node:assert/strict";
import { gymPlan, runDraft, HABIT_IDEAS, FIRST_RUN } from "../js/welcomePlan.js";
import { EX } from "../js/gym/gymData.js";
import { normalizeWorkout } from "../js/gym/gymModel.js";
import { AREA_IDS, NO_AREA } from "../js/today/areasModel.js";

test("introdução: o plano de ginásio cobre os dias escolhidos, com exercícios que existem", () => {
  for (const home of [false, true]) for (const trained of [false, true]) for (let n = 1; n <= 6; n++) {
    const days = Array.from({ length: n }, (_, i) => i), plan = gymPlan({ days, home, trained });
    assert.deepEqual(plan.flatMap(w => w.days).sort(), days);
    for (const w of plan) {
      assert.ok(normalizeWorkout({ id: "a", ...w }), w.name);
      for (const e of w.ex) {
        assert.ok(EX[e.id], e.id);
        if (home) assert.equal(EX[e.id].eq, "corpo", e.id);
      }
    }
  }
  assert.deepEqual(gymPlan({ days: [4, 0, 2], trained: true }).map(w => w.name), ["Empurrar", "Puxar", "Pernas"]);
  assert.equal(gymPlan({ days: [0, 1, 2, 3, 4, 5, 6] }).flatMap(w => w.days).length, 6);
});

test("introdução: o plano de corrida aceita quem começa do zero e avisa quando é longe", () => {
  const base = { perWeek: 3, startDate: "2027-01-04" };
  const first = runDraft({ ...base, ...FIRST_RUN, goalKm: 5 });
  assert.equal(first.plan.goalKm, 5);
  assert.ok(first.weeks > 10 && first.weeks <= 30);
  assert.deepEqual(runDraft({ ...base, ...FIRST_RUN, goalKm: 21.1 }), { error: "long", fits: 5 });
  assert.equal(runDraft({ ...base, nowKm: 6, nowMin: 40, goalKm: 5 }).error, "reached");
  for (const [nowKm, nowMin] of [[NaN, 20], [3, NaN], [0.5, 4], [5, 3]]) assert.equal(runDraft({ ...base, nowKm, nowMin, goalKm: 10 }).error, "numbers");
});

test("introdução: as ideias de hábitos têm áreas válidas", () => {
  for (const h of HABIT_IDEAS) assert.ok([...AREA_IDS, NO_AREA].includes(h.area), h.name);
});
