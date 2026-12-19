import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const sw = readFileSync(join(root, "sw.js"), "utf8");
const block = sw.match(/const PRECACHE = \[([\s\S]*?)\];/);
const items = block ? [...block[1].matchAll(/["']([^"']+)["']/g)].map(m => m[1]) : [];

function jsFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? jsFiles(full) : full.endsWith(".js") ? [full] : [];
  });
}

test("PRECACHE existe e tem itens", () => {
  assert.ok(items.length > 0);
});

test("PRECACHE inclui todos os .js de js/", () => {
  for (const file of jsFiles(join(root, "js"))) {
    const rel = "./" + relative(root, file).split("\\").join("/");
    assert.ok(items.includes(rel), `falta ${rel}`);
  }
});

test("PRECACHE inclui a shell", () => {
  for (const p of ["./", "./index.html", "./styles.css", "./fonts/geist.woff2", "./manifest.webmanifest", "./icons/icon.svg"]) {
    assert.ok(items.includes(p), `falta ${p}`);
  }
});

test("PRECACHE só tem caminhos relativos ou jsdelivr", () => {
  for (const p of items) {
    assert.ok(p.startsWith("./") || p.startsWith("https://cdn.jsdelivr.net/"), p);
  }
});

test("activate só apaga caches antigas desta app", () => {
  assert.match(sw, /k\.startsWith\("calorias-shell-"\)\s*&&\s*k !== CACHE/);
});
