// safeUrl.js
// Validação de links de calendário (sem imports: serve a função e os testes).
// Recusa tudo o que não seja um https público: credenciais, portas, hosts
// internos e IPs privados, de loopback ou de link-local.

function ipv4Private(a, b) {
  return a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127);
}

// IPv4 ou IPv6 (com ou sem []) privado/reservado? Texto não reconhecido conta como privado.
export function isPrivateIp(ip) {
  const s = String(ip ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const p = v4.slice(1).map(Number);
    if (p.some(n => n > 255)) return true;
    return ipv4Private(p[0], p[1]);
  }
  if (!s.includes(":")) return true;
  if (s === "::" || s === "::1") return true;
  const mapped = s.match(/^(?:0*:){0,5}:?ffff:(.+)$/) || s.match(/^::ffff:(.+)$/);
  if (mapped) {
    const rest = mapped[1];
    if (rest.includes(".")) return isPrivateIp(rest);
    const h = rest.split(":");
    if (h.length === 2 && h.every(x => /^[0-9a-f]{1,4}$/.test(x))) {
      const hi = parseInt(h[0], 16);
      return ipv4Private(hi >> 8, hi & 255);
    }
    return true;
  }
  const first = s.split(":")[0];
  if (first === "") return false;
  const n = parseInt(first, 16);
  if (Number.isNaN(n)) return true;
  return (n & 0xfe00) === 0xfc00 || (n & 0xffc0) === 0xfe80;
}

export function isSafeFeedUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (host.includes(":")) return !isPrivateIp(host);
  if (host === "localhost" || /\.(localhost|local|internal|localdomain|home|lan)$/.test(host)) return false;
  // Só dígitos (decimal) ou hex (0x...): formas alternativas de escrever um IP.
  if (/^[0-9a-fx.]+$/.test(host) && /^(0x[0-9a-f]*|[0-9.]+)$/.test(host.split(".").pop())) {
    return false;
  }
  if (!host.includes(".")) return false;
  return true;
}
