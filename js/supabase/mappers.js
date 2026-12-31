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

// ---------- Agenda ----------
// O Postgres devolve "time" como "HH:MM:SS"; localmente guardamos "HH:MM".
function toHHMM(value) {
  return typeof value === "string" && /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : null;
}

export function entryToRow(entry, userId) {
  return {
    id: entry.id,
    user_id: userId,
    kind: entry.kind,
    title: entry.title,
    entry_date: entry.date,
    start_time: entry.startTime ?? null,
    end_time: entry.endTime ?? null,
    done: !!entry.done,
    notes: entry.notes ? entry.notes : null,
    area: entry.area ?? null,
  };
}

export function rowToEntry(row) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    date: typeof row.entry_date === "string" ? row.entry_date.slice(0, 10) : row.entry_date,
    startTime: toHHMM(row.start_time),
    endTime: toHHMM(row.end_time),
    done: !!row.done,
    notes: row.notes ?? "",
    area: row.area ?? null,
  };
}

export function listToRow(list, userId) {
  return { id: list.id, user_id: userId, name: list.name, slug: list.slug ?? null, position: list.position };
}

export function rowToList(row) {
  return { id: row.id, name: row.name, slug: row.slug ?? null, position: Number(row.position) || 0 };
}

export function listItemToRow(item, userId) {
  return { id: item.id, user_id: userId, list_id: item.listId, text: item.text, done: !!item.done, position: item.position,
    due_date: item.dueDate ?? null, due_time: item.dueDate ? item.dueTime ?? null : null };
}

export function rowToListItem(row) {
  return { id: row.id, listId: row.list_id, text: row.text, done: !!row.done, position: Number(row.position) || 0,
    dueDate: row.due_date ? String(row.due_date).slice(0, 10) : null,
    dueTime: row.due_date && row.due_time ? String(row.due_time).slice(0, 5) : null };
}

// hasTimetable é só do cliente (vem da RPC has_timetable), nunca vai para a tabela.
export function settingsToRow(settings, userId) {
  return {
    user_id: userId,
    sleep_minutes: settings.sleepMinutes,
    prep_minutes: settings.prepMinutes,
    free_day_bedtime: settings.freeDayBedtime ?? null,
    default_lists_created: !!settings.defaultListsCreated,
    money_auto_diary: settings.moneyAutoDiary !== false,
    money_auto_car: settings.moneyAutoCar !== false,
    water_goal: settings.waterGoal ?? 8,
    glass_ml: settings.glassMl ?? 250,
    streak_water: settings.streakWater !== false,
    streak_food: settings.streakFood !== false,
    streak_run: settings.streakRun !== false,
    step_goal: settings.stepGoal ?? null,
    streak_steps: settings.streakSteps === true,
    gym_days: settings.gymDays ?? "nnnnnnn",
    areas: settings.areas ?? null,
  };
}

export function rowToSettings(row) {
  return {
    sleepMinutes: Number(row.sleep_minutes),
    prepMinutes: Number(row.prep_minutes),
    freeDayBedtime: toHHMM(row.free_day_bedtime),
    defaultListsCreated: !!row.default_lists_created,
    // Sem a coluna (linha antiga), as fontes automáticas ficam ligadas.
    moneyAutoDiary: row.money_auto_diary !== false,
    moneyAutoCar: row.money_auto_car !== false,
    waterGoal: Number(row.water_goal) || 8,
    glassMl: Number(row.glass_ml) || 250,
    streakWater: row.streak_water !== false,
    streakFood: row.streak_food !== false,
    streakRun: row.streak_run !== false,
    stepGoal: row.step_goal ?? null,
    streakSteps: row.streak_steps === true,
    gymDays: row.gym_days ?? "nnnnnnn",
    areas: row.areas ?? null,
  };
}
