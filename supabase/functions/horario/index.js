// Função Edge `horario`: lê o feed iCalendar do utilizador e devolve os eventos.
// O link vive em `timetable_sources` (sem acesso para a app), por isso lê-se com a service role.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { parseIcs } from "./ics.js";
import { isSafeFeedUrl, isPrivateIp } from "./safeUrl.js";

const MAX_SALTOS = 3;
const INTERVALO_MS = 30 * 1000;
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

// Resolve o host e recusa se algum IP for privado (quando o runtime o permite).
async function dnsSeguro(link) {
  if (typeof Deno?.resolveDns !== "function") return true;
  const host = new URL(link).hostname.replace(/^\[|\]$/g, "");
  const ips = [];
  for (const tipo of ["A", "AAAA"]) {
    try { ips.push(...(await Deno.resolveDns(host, tipo))); } catch { /* sem registos deste tipo */ }
  }
  return ips.length > 0 && !ips.some(isPrivateIp);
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
    .select("url, last_fetch_at")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (fonteError) {
    console.error("horario: erro a ler a fonte");
    return json(502, { error: "upstream_failed" });
  }
  if (!fonte?.url || typeof fonte.url !== "string" || !isSafeFeedUrl(fonte.url)) {
    return json(404, { error: "no_timetable" });
  }
  if (fonte.last_fetch_at && Date.now() - new Date(fonte.last_fetch_at).getTime() < INTERVALO_MS) {
    return json(429, { error: "too_many_requests" });
  }
  const { error: marcaError } = await admin
    .from("timetable_sources")
    .update({ last_fetch_at: new Date().toISOString() })
    .eq("user_id", userData.user.id);
  if (marcaError) console.error("horario: erro a guardar o último pedido");

  try {
    let atual = fonte.url;
    for (let salto = 0; salto <= MAX_SALTOS; salto++) {
      if (!(await dnsSeguro(atual))) {
        console.error("horario: destino recusado");
        return json(502, { error: "upstream_failed" });
      }
      // Sem seguir redirecionamentos automaticamente: cada salto é validado.
      const res = await fetch(atual, { signal: AbortSignal.timeout(10000), redirect: "manual" });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        const destino = res.headers.get("location");
        let proximo = null;
        try { proximo = destino ? new URL(destino, atual).href : null; } catch { /* inválido */ }
        if (!proximo || !isSafeFeedUrl(proximo)) {
          console.error("horario: redirect bloqueado");
          return json(502, { error: "upstream_failed" });
        }
        atual = proximo;
        continue;
      }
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
    }
    console.error("horario: demasiados redirects");
    return json(502, { error: "upstream_failed" });
  } catch (_e) {
    console.error("horario: falha ao obter o feed");
    return json(502, { error: "upstream_failed" });
  }
});
