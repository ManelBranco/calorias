// Service worker do Prumo: shell offline, rede primeiro para ficheiros da app.
// Nunca toca em pedidos que não sejam GET nem no Supabase / Open Food Facts.
const CACHE = "calorias-shell-v20";
const NETWORK_TIMEOUT_MS = 4000;
const CDN_PREFIXES = ["https://cdn.jsdelivr.net/", "https://esm.sh/", "https://unpkg.com/"];

const PRECACHE = [
  "./",
  "./index.html",
  "./styles.css",
  "./fonts/geist.woff2",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./js/admin/adminUI.js",
  "./js/admin/demoData.js",
  "./js/agenda/agendaState.js",
  "./js/agenda/calendarSources.js",
  "./js/agenda/calendarUI.js",
  "./js/agenda/entryModal.js",
  "./js/agenda/excelDates.js",
  "./js/agenda/importModal.js",
  "./js/agenda/weekGrid.js",
  "./js/agenda/xlsx.js",
  "./js/agenda/listsUI.js",
  "./js/agenda/settingsUI.js",
  "./js/agenda/sleep.js",
  "./js/agenda/sleepCard.js",
  "./js/agenda/timetable.js",
  "./js/agenda/feedUrl.js",
  "./supabase/functions/horario/safeUrl.js",
  "./js/api.js",
  "./js/food/foodSearch.js",
  "./js/food/genericFoods.js",
  "./js/auth.js",
  "./js/authUI.js",
  "./js/calculations.js",
  "./js/car/carCalc.js",
  "./js/car/carExtras.js",
  "./js/car/carFormat.js",
  "./js/car/carModals.js",
  "./js/car/carModel.js",
  "./js/car/carState.js",
  "./js/car/carUI.js",
  "./js/car/dialogs.js",
  "./js/car/expenseModal.js",
  "./js/car/photoImage.js",
  "./js/car/photoModal.js",
  "./js/car/photoStore.js",
  "./js/car/photoSync.js",
  "./js/money/moneyModel.js",
  "./js/money/moneyModals.js",
  "./js/money/moneyState.js",
  "./js/money/moneyUI.js",
  "./js/money/moneyCharts.js",
  "./js/money/moneyAmount.js",
  "./js/money/moneyCalc.js",
  "./js/money/moneyFormat.js",
  "./js/export/exportCharts.js",
  "./js/export/exportData.js",
  "./js/export/exportUI.js",
  "./js/export/xlsxWrite.js",
  "./js/gym/gymBody.js",
  "./js/gym/gymData.js",
  "./js/gym/gymModel.js",
  "./js/gym/gymParts.js",
  "./js/gym/gymState.js",
  "./js/gym/gymStats.js",
  "./js/gym/gymUI.js",
  "./js/run/runCharts.js",
  "./js/run/runFormat.js",
  "./js/run/runModals.js",
  "./js/run/runModel.js",
  "./js/run/runPlan.js",
  "./js/run/runState.js",
  "./js/run/runUI.js",
  "./js/run/stepsModel.js",
  "./js/run/stepsState.js",
  "./js/run/stepsUI.js",
  "./js/charts.js",
  "./js/diaryUI.js",
  "./js/food/mealPhoto.js",
  "./js/food/mealTotal.js",
  "./js/macro.js",
  "./js/i18n.js",
  "./js/i18n/strings.js",
  "./js/icons.js",
  "./js/langUI.js",
  "./js/main.js",
  "./js/pwa.js",
  "./js/push.js",
  "./js/modalUI.js",
  "./js/profileUI.js",
  "./js/scanner.js",
  "./js/state.js",
  "./js/storage.js",
  "./js/supabase/dataService.js",
  "./js/supabase/mappers.js",
  "./js/supabase/supabaseClient.js",
  "./js/sync/merge.js",
  "./js/sync/outbox.js",
  "./js/tdee.js",
  "./js/today/captureLang.js",
  "./js/today/goalsUI.js",
  "./js/today/habitsState.js",
  "./js/today/morningModel.js",
  "./js/today/quickCapture.js",
  "./js/today/streakModel.js",
  "./js/today/areaSelect.js",
  "./js/today/areasModel.js",
  "./js/today/areasUI.js",
  "./js/today/todayModel.js",
  "./js/today/todayUI.js",
  "./js/today/voice.js",
  "./js/today/waterModel.js",
  "./js/today/waterState.js",
  "./js/today/weekModel.js",
  "./js/today/weekUI.js",
  "./js/utils.js",
  "./js/weightUI.js",
  "./js/welcome.js",
  "./js/welcomePlan.js",
  "https://cdn.jsdelivr.net/npm/chart.js@4.6.3/dist/chart.umd.min.js",
  "https://cdn.jsdelivr.net/npm/fullcalendar@6.1.22/index.global.min.js",
  "https://cdn.jsdelivr.net/npm/@fullcalendar/core@6.1.22/locales/pt.global.min.js",
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      Promise.all(
        PRECACHE.map(url =>
          // CDN com SRI: pedido CORS (resposta opaca falharia a verificação).
          cache.add(
            url.startsWith("https://")
              ? new Request(url, { mode: "cors", credentials: "omit", cache: "reload" })
              : new Request(url, { cache: "reload" })
          )
        )
      )
    )
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("calorias-shell-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

// Resumo da manhã. Tem de mostrar sempre uma notificação (regra do iPhone).
self.addEventListener("push", event => {
  let message = {};
  try { message = event.data?.json() ?? {}; } catch { /* texto inválido */ }
  event.waitUntil(self.registration.showNotification(message.title || "Prumo", {
    body: message.body || "O teu dia está pronto.",
    icon: "./icons/icon-192.png",
    tag: "resumo-da-manha",
    lang: "pt-PT",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
      const open = windows.find(w => w.url.startsWith(self.registration.scope));
      return open ? open.focus() : self.clients.openWindow("./");
    })
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return;
  if (url.hostname.endsWith(".supabase.co") || url.hostname.endsWith(".openfoodfacts.org")) return;

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
  } else if (CDN_PREFIXES.some(prefix => request.url.startsWith(prefix))) {
    event.respondWith(cacheFirst(request));
  }
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetchWithTimeout(freshRequest(request), NETWORK_TIMEOUT_MS);
    if (response.ok) {
      cache.put(request, response.clone()).catch(() => {});
      return response;
    }
    // Resposta de erro (ex.: 404/5xx): nunca vai para a cache; numa navegação
    // prefere a shell guardada.
    if (request.mode === "navigate") {
      const shell = await cache.match("./index.html");
      if (shell) return shell;
    }
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const shell = await cache.match("./index.html");
      if (shell) return shell;
    }
    return Response.error();
  }
}

// Ignora a cache HTTP (GitHub Pages usa max-age=600) para não misturar versões.
function freshRequest(request) {
  try {
    return new Request(request, { cache: "no-cache" });
  } catch {
    return new Request(request.url, { cache: "no-cache", credentials: "same-origin" });
  }
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    fetch(request).then(
      response => {
        clearTimeout(timer);
        resolve(response);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => {});
  return response;
}
