// webpush.js
// Web Push sem dependências (RFC 8291 + RFC 8292), só com WebCrypto. Corre em Deno e Node.

const enc = new TextEncoder();
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

// O endereço vem do aparelho: só se envia para os serviços de notificações conhecidos.
export function isPushEndpoint(value) {
  let u;
  try { u = new URL(String(value)); } catch { return false; }
  return u.protocol === "https:" && !u.port && !u.username && !u.password && HOSTS.some(re => re.test(u.hostname));
}

export function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(text) {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

// opts (chaves e salt fixos) só serve para o teste com o exemplo da norma.
export async function encrypt(plaintext, p256dh, auth, opts = {}) {
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const uaPublic = fromB64url(p256dh);
  const keys = opts.keys ?? await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, keys.privateKey, 256));

  const prkKey = await hmac(fromB64url(auth), shared);
  const ikm = await hmac(prkKey, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic, Uint8Array.of(1)));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode("Content-Encoding: aes128gcm\0\x01"))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode("Content-Encoding: nonce\0\x01"))).slice(0, 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(plaintext), Uint8Array.of(2))));
  return concat(salt, Uint8Array.of(0, 0, 16, 0, asPublic.length), asPublic, body);
}

export async function generateVapid() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return {
    publicKey: b64url(await crypto.subtle.exportKey("raw", keys.publicKey)),
    privateJwk: await crypto.subtle.exportKey("jwk", keys.privateKey),
  };
}

export async function vapidHeader(endpoint, { publicKey, privateJwk }, subject, now = Date.now()) {
  const part = value => b64url(enc.encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const key = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64url(signature)}, k=${publicKey}`;
}

// Devolve o estado HTTP do serviço de notificações.
export async function sendPush({ endpoint, p256dh, auth }, message, vapid, subject) {
  if (!isPushEndpoint(endpoint)) return 400;
  const res = await fetch(endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: await vapidHeader(endpoint, vapid, subject),
      "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "7200", Urgency: "normal",
    },
    body: await encrypt(JSON.stringify(message), p256dh, auth),
  });
  await res.body?.cancel();
  return res.status;
}
