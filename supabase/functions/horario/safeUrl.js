// safeUrl.js
// Validação de links de calendário (sem imports: serve a função e os testes).
// Recusa tudo o que não seja um https público: credenciais, portas, hosts
// internos e IPs privados, de loopback ou de link-local.

function ipv4Private(a, b, c) {
  return a === 10 || a === 127 || a === 0 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 100 && b >= 64 && b <= 127);
}

// IPv6 em 8 hextets (números), ou null se não for interpretável.
function parseIpv6(s) {
  let text = s;
  const tail = text.match(/^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (tail) {
    const q = tail[2].split(".").map(Number);
    if (q.some(n => n > 255)) return null;
    text = tail[1] + ((q[0] << 8) | q[1]).toString(16) + ":" + ((q[2] << 8) | q[3]).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const side = h => (h === "" ? [] : h.split(":"));
  const head = side(halves[0]);
  const rest = halves.length === 2 ? side(halves[1]) : [];
  let groups;
  if (halves.length === 2) {
    const fill = 8 - head.length - rest.length;
    if (fill < 1) return null;
    groups = [...head, ...Array(fill).fill("0"), ...rest];
  } else groups = head;
  if (groups.length !== 8 || !groups.every(g => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map(g => parseInt(g, 16));
}

// IPv4 ou IPv6 (com ou sem []) privado/reservado? O que não se percebe conta como privado.
// IPv6: só é público dentro de 2000::/3, sem NAT64 (64:ff9b::/96) nem 6to4 (2002::/16).
export function isPrivateIp(ip) {
  const s = String(ip ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const p = v4.slice(1).map(Number);
    if (p.some(n => n > 255)) return true;
    return ipv4Private(p[0], p[1], p[2]);
  }
  const g = s.includes(":") ? parseIpv6(s) : null;
  if (!g) return true;
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2002) return true;
  return false;
}

export function isSafeFeedUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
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
