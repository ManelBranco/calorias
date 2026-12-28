// Função Edge `prato`: recebe a foto de uma refeição e devolve os alimentos com
// calorias e macros estimados. A chave do OpenRouter vive só nos segredos do
// Supabase (OPENROUTER_API_KEY). A foto não é guardada nem registada.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { buildRequest, isImage, parseMeal, MAX_IMAGE_CHARS } from "./meal.js";

const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { ...CORS, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const auth = req.headers.get("Authorization") || "";
  if (!auth) return json(401, { error: "unauthorized" });
  const url = Deno.env.get("SUPABASE_URL");
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) return json(401, { error: "unauthorized" });

  const key = Deno.env.get("OPENROUTER_API_KEY");
  if (!key) return json(503, { error: "not_configured" });

  if (Number(req.headers.get("content-length")) > MAX_IMAGE_CHARS + 1000) return json(413, { error: "too_large" });
  let body;
  try { body = await req.json(); } catch { return json(400, { error: "invalid" }); }
  if (!isImage(body?.image)) return json(400, { error: "invalid" });

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const { data: claim, error: claimError } = await admin.rpc("claim_photo_scan", { p_user: userData.user.id });
  if (claimError) {
    console.error("prato: erro no limite de fotos");
    return json(502, { error: "upstream_failed" });
  }
  if (claim !== "ok") return json(429, { error: claim });

  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildRequest({ image: body.image, lang: body.lang, model: Deno.env.get("PRATO_MODEL") || DEFAULT_MODEL })),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      console.error("prato: OpenRouter HTTP", res.status);
      await res.body?.cancel();
      // 401: chave errada. 402: sem saldo.
      return json([401, 402].includes(res.status) ? 503 : 502, { error: [401, 402].includes(res.status) ? "not_configured" : "upstream_failed" });
    }
    const items = parseMeal((await res.json())?.choices?.[0]?.message?.content);
    if (!items) {
      console.error("prato: resposta sem o formato esperado");
      return json(502, { error: "upstream_failed" });
    }
    return json(200, { items });
  } catch (_e) {
    console.error("prato: falha no pedido");
    return json(502, { error: "upstream_failed" });
  }
});
