import { test } from "node:test";
import assert from "node:assert/strict";
import { encrypt, vapidHeader, generateVapid, isPushEndpoint, b64url, fromB64url } from "../supabase/functions/resumo/webpush.js";

// Exemplo da RFC 8291, apêndice A (chaves públicas da norma, não são segredos).
test("web push: cifra igual ao exemplo da norma", async () => {
  const asPublic = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const raw = fromB64url(asPublic);
  const jwk = { kty: "EC", crv: "P-256", x: b64url(raw.slice(1, 33)), y: b64url(raw.slice(33)), ext: true };
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const keys = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, false, ["deriveBits"]),
  };
  const out = await encrypt(
    "When I grow up, I want to be a watermelon",
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    "BTBZMqHH6r4Tts7J_aSIgg", { keys, salt: fromB64url("DGv6ra1nlYgDCS1FRnbzlw") });
  assert.equal(b64url(out), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("web push: a assinatura é válida e aponta para o serviço certo", async () => {
  const v = await generateVapid();
  const header = await vapidHeader("https://web.push.apple.com/abc", v, "https://exemplo.pt/", 0);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.equal(k, v.publicKey);
  const [h, p, s] = t.split(".");
  const claims = JSON.parse(new TextDecoder().decode(fromB64url(p)));
  assert.deepEqual(claims, { aud: "https://web.push.apple.com", exp: 43200, sub: "https://exemplo.pt/" });
  const key = await crypto.subtle.importKey("raw", fromB64url(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.equal(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromB64url(s), new TextEncoder().encode(`${h}.${p}`)), true);
});

test("web push: só envia para serviços de notificações", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/x", "https://db5p.notify.windows.com/w/?token=x"]) assert.equal(isPushEndpoint(ok), true, ok);
  for (const bad of ["http://fcm.googleapis.com/x", "https://exemplo.pt/x", "https://fcm.googleapis.com.exemplo.pt/x", "https://evilpush.apple.com.pt/", "https://xnotify.windows.com/", "https://fcm.googleapis.com:8443/x", "x"]) assert.equal(isPushEndpoint(bad), false, bad);
});
