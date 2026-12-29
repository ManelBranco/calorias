// Função Edge `prato`: recebe a foto de uma refeição e devolve os alimentos com
// calorias e macros estimados. Usa a IA da Cloudflare (Workers AI, quota
// grátis diária). A conta e a chave vivem só nos segredos do Supabase
// (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN). A foto não é guardada nem registada.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { buildRequest, failureOf, isImage, parseMeal, MAX_IMAGE_CHARS } from "./meal.js";

const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { ...CORS, "Content-Type": "application/json" },
});

// Aceita o segredo mesmo colado com espaços, aspas ou "Bearer " à frente.
const secret = name => (Deno.env.get(name) ?? "").replace(/^\s*Bearer\s+|["'\s]/gi, "");

// Quando a Cloudflare recusa a entrada: diz nos registos se o mal é do token ou da conta, sem os escrever.
async function explainRefusal(account, key, text) {
  const check = await fetch("https://api.cloudflare.com/client/v4/user/tokens/verify", {
    headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000),
  }).then(r => r.status).catch(() => 0);
  const codes = [...text.matchAll(/"code":\s*(\d+)/g)].map(m => m[1]).join(",");
  console.error(`prato: códigos ${codes} | token verificado HTTP ${check} | formato do token ${/^cf[a-z]*_/.test(key)} | formato da conta ${/^[0-9a-f]{32}$/i.test(account)}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const auth = req.headers.get("Authorization") || "";
  if (!auth) return json(401, { error: "unauthorized" });
  const url = Deno.env.get("SUPABASE_URL");
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData?.user) return json(401, { error: "unauthorized" });

  const account = secret("CLOUDFLARE_ACCOUNT_ID");
  const key = secret("CLOUDFLARE_API_TOKEN");
  if (!account || !key) return json(503, { error: "not_configured" });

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
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildRequest({ image: body.image, lang: body.lang, model: Deno.env.get("PRATO_MODEL") || DEFAULT_MODEL })),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      const text = await res.text();
      const error = failureOf(res.status, text);
      console.error("prato: Cloudflare HTTP", res.status, error);
      if (error === "not_configured") await explainRefusal(account, key, text);
      return json({ not_configured: 503, app_limit: 429 }[error] ?? 502, { error });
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
