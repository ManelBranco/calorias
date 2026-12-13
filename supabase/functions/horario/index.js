// Função Edge `horario`: lê o feed iCalendar do utilizador e devolve os eventos.
// O link vive em `timetable_sources` (sem acesso para a app), por isso lê-se com a service role.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { parseIcs } from "./ics.js";

const PREFIXO = "https://inforestudante.ipleiria.pt/";
const MAX_BYTES = 2 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// Lê o corpo até ao limite; devolve null se ultrapassar.
async function lerCorpo(res) {
  const declarado = Number(res.headers.get("content-length"));
  if (declarado > MAX_BYTES) return null;
  if (!res.body) return "";
  const reader = res.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    partes.push(value);
  }
  const todos = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { todos.set(p, pos); pos += p.byteLength; }
  return new TextDecoder().decode(todos);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: CORS });

  const auth = req.headers.get("Authorization") || "";
  if (!auth) return json(401, { error: "unauthorized" });

  const url = Deno.env.get("SUPABASE_URL");
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: auth } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) return json(401, { error: "unauthorized" });

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const { data: fonte, error: fonteError } = await admin
    .from("timetable_sources")
    .select("url")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (fonteError) {
    console.error("horario: erro a ler a fonte");
    return json(502, { error: "upstream_failed" });
  }
  if (!fonte?.url) return json(404, { error: "no_timetable" });
  if (typeof fonte.url !== "string" || !fonte.url.startsWith(PREFIXO)) {
    return json(404, { error: "no_timetable" });
  }

  try {
    // Sem seguir redirecionamentos: evita sair do domínio validado.
    const res = await fetch(fonte.url, { signal: AbortSignal.timeout(10000), redirect: "manual" });
    if (res.status !== 200) {
      console.error("horario: HTTP", res.status);
      return json(502, { error: "upstream_failed" });
    }
    const texto = await lerCorpo(res);
    if (texto === null) {
      console.error("horario: corpo demasiado grande");
      return json(502, { error: "upstream_failed" });
    }
    return json(200, { events: parseIcs(texto), fetchedAt: new Date().toISOString() });
  } catch (_e) {
    console.error("horario: falha ao obter o feed");
    return json(502, { error: "upstream_failed" });
  }
});
