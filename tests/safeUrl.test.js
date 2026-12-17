import test from "node:test";
import assert from "node:assert/strict";
import { isSafeFeedUrl, isPrivateIp } from "../supabase/functions/horario/safeUrl.js";
import { normalizeFeedUrl, isPublicFeedUrl } from "../js/agenda/feedUrl.js";

test("isSafeFeedUrl aceita calendários públicos https", () => {
  for (const u of [
    "https://calendar.google.com/calendar/ical/x/basic.ics",
    "https://outlook.office365.com/owa/calendar/a/b/calendar.ics",
    "https://inforestudante.ipleiria.pt/nonio/x",
  ]) assert.equal(isSafeFeedUrl(u), true, u);
});

test("isSafeFeedUrl recusa links perigosos", () => {
  for (const u of [
    "http://calendar.google.com/a",
    "https://user:pw@calendar.google.com/a",
    "https://calendar.google.com:8443/a",
    "https://localhost/a", "https://foo.localhost/a",
    "https://printer.local/a", "https://x.internal/a",
    "https://127.0.0.1/a", "https://10.0.0.5/a", "https://172.16.0.1/a",
    "https://172.31.255.255/a", "https://192.168.1.1/a",
    "https://169.254.169.254/a", "https://100.64.0.1/a", "https://0.0.0.0/a",
    "https://[::1]/a", "https://[fd00::1]/a", "https://[fe80::1]/a",
    "https://[::ffff:127.0.0.1]/a",
    "https://2130706433/a",
    "https://localhost./", "https://a.localhost./", "https://foo.local./", "https://x.internal./",
    "https://0x7f.0.0.1/", "https://127.1/", "https://017700000001/",
    "notaurl", "",
  ]) assert.equal(isSafeFeedUrl(u), false, u);
});

test("isPrivateIp", () => {
  assert.equal(isPrivateIp("10.1.2.3"), true);
  assert.equal(isPrivateIp("8.8.8.8"), false);
  assert.equal(isPrivateIp("::1"), true);
  assert.equal(isPrivateIp("2606:4700::1"), false);
  assert.equal(isPrivateIp("::ffff:7f00:1"), true);
  for (const ip of ["64:ff9b::a9fe:a9fe", "2002::1", "::7f00:1", "0:0:0:0:0:0:0:1", "0::1", "224.0.0.1", "198.18.0.1", "255.255.255.255", "192.0.0.1", "nonsense"])
    assert.equal(isPrivateIp(ip), true, ip);
});

test("normalizeFeedUrl", () => {
  assert.equal(normalizeFeedUrl("webcal://calendar.google.com/x.ics"), "https://calendar.google.com/x.ics");
  assert.equal(normalizeFeedUrl("  https://a.pt/x.ics "), "https://a.pt/x.ics");
  assert.equal(normalizeFeedUrl("http://a.pt/x"), null);
  assert.equal(normalizeFeedUrl("https://a.pt/" + "x".repeat(1995)), null);
  assert.equal(normalizeFeedUrl(null), null);
});

test("normalizeFeedUrl: esquema em maiúsculas e limite de 2000", () => {
  assert.equal(normalizeFeedUrl("HTTPS://a.pt/x"), "https://a.pt/x");
  const base = "https://a.pt/";
  assert.equal(normalizeFeedUrl(base + "x".repeat(2000 - base.length)).length, 2000);
  assert.equal(normalizeFeedUrl(base + "x".repeat(2001 - base.length)), null);
  assert.equal(isPublicFeedUrl("https://localhost./"), false);
  assert.equal(isPublicFeedUrl("https://calendar.google.com/x"), true);
});
