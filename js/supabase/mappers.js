// mappers.js
// Conversões puras entre o estado local (camelCase) e as linhas do Supabase
// (snake_case). Sem dependências, para poderem ser testadas com node --test.

export function profileToRow(profile, userId) {
  return {
    id: userId,
    gender: profile.gender,
    age: profile.age,
    weight: profile.weight,
    height: profile.height,
    activity: profile.activity,
    goal: profile.goal,
    macro_plan: profile.macroPlan,
  };
}

// O resultado deve passar depois por validateProfile.
export function rowToProfile(row) {
  return {
    gender: row.gender,
    age: Number(row.age),
    weight: Number(row.weight),
    height: Number(row.height),
    activity: row.activity,
    goal: row.goal,
    macroPlan: row.macro_plan,
  };
}
