// Função Edge `resumo`: entrega as notificações da manhã.
// GET            chave pública para o browser subscrever (criada na primeira vez)
// POST send      só o cron (x-cron-secret): entrega o que já está na hora
// POST test      utilizador com sessão: envia um teste para um aparelho seu
// Nunca regista endereços, textos nem chaves.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { generateVapid, sendPush } from "./webpush.js";

const SUBJECT = "https://manelbranco.github.io/calorias/";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));

async function config() {
  const read = () => admin.from("push_config").select("vapid_public, vapid_private, cron_secret").single();
  let { data, error } = await read();
  if (error) throw new Error("config");
  if (!data.vapid_public) {
    const v = await generateVapid();
    // Só grava se ninguém gravou entretanto; depois lê o que ficou.
    await admin.from("push_config").update({ vapid_public: v.publicKey, vapid_private: v.privateJwk }).is("vapid_public", null);
    ({ data, error } = await read());
    if (error || !data.vapid_public) throw new Error("config");
  }
  return { vapid: { publicKey: data.vapid_public, privateJwk: data.vapid_private }, cronSecret: data.cron_secret };
}

async function sameSecret(a, b) {
  const digest = async s => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.every((v, i) => v === y[i]);
}

async function deliver(row, message, vapid) {
  let status = 0;
  try { status = await sendPush(row, message, vapid, SUBJECT); } catch { /* sem resposta */ }
  // O aparelho já não existe ou tirou a autorização.
  if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", row.subscription_id);
  return status;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: CORS });
  try {
    const { vapid, cronSecret } = await config();
    if (req.method === "GET") return json(200, { publicKey: vapid.publicKey });
    if (req.method !== "POST") return json(405, { error: "method" });
    const body = await req.json().catch(() => ({}));

    if (body.action === "send") {
      if (!(await sameSecret(req.headers.get("x-cron-secret") ?? "", cronSecret))) return json(401, { error: "unauthorized" });
      const { data, error } = await admin.rpc("claim_push_messages");
      if (error) throw new Error("claim");
      const counts = {};
      for (let i = 0; i < data.length; i += 20) {
        const statuses = await Promise.all(data.slice(i, i + 20).map(r => deliver(r, { title: r.title, body: r.body }, vapid)));
        statuses.forEach(s => { counts[s] = (counts[s] ?? 0) + 1; });
      }
      if (data.length) console.log("resumo:", JSON.stringify(counts));
      return json(200, { sent: data.length });
    }

    if (body.action === "test") {
      const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
      const { data: user } = await admin.auth.getUser(token);
      if (!user?.user) return json(401, { error: "unauthorized" });
      const { data, error } = await admin.rpc("claim_push_test", { p_user: user.user.id, p_endpoint: String(body.endpoint ?? "") });
      if (error) throw new Error("test");
      if (!data.length) return json(429, { error: "wait" });
      const status = await deliver(data[0], { title: "Bom dia", body: "É assim que o teu resumo da manhã vai chegar." }, vapid);
      return status >= 200 && status < 300 ? json(200, { ok: true }) : json(502, { error: "push_failed", status });
    }
    return json(400, { error: "action" });
  } catch (e) {
    console.error("resumo: erro", e?.message);
    return json(500, { error: "failed" });
  }
});
