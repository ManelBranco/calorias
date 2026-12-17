# Passo 1 (PWA, horário genérico, Dinheiro): plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tornar a app instalável, aceitar o horário de qualquer calendário iCal e acrescentar o separador Dinheiro com gráficos intuitivos.

**Architecture:**
- JS vanilla em módulos ES, sem build.
- Alojada no GitHub Pages, na subpasta `/calorias/`, por isso todos os caminhos são relativos.
- Supabase com RLS, outbox offline e merge no login.
- O Dinheiro segue o padrão do Carro: model, calc, state, UI e extras com os gráficos.

**Tech Stack:** Chart.js 4.6.3 e FullCalendar 6.1.22, ambos globais e já carregados; `node --test`; Deno na Edge Function.

**Spec:** `docs/superpowers/specs/2026-12-16-dinheiro-pwa-design.md`

## Global Constraints
- O texto da interface é em PT-PT e os valores em € usam `currencyFormatter` de `js/utils.js`.
- O link do horário nunca aparece em código, logs, erros nem testes. Nunca se faz SELECT de `timetable_sources.url` a partir da app.
- Nunca se usa `innerHTML` com texto do utilizador: usa-se `el()` ou `textContent`.
- Todas as mutações vão por `withUser(syncUserId())` → outbox. Estado só do dispositivo (os interruptores das fontes automáticas e o mês mostrado) nunca entra no outbox.
- O service worker nunca guarda em cache pedidos que não sejam GET, nem pedidos ao Supabase ou ao Open Food Facts.
- Os caminhos são relativos (`./`) para funcionarem em `/calorias/`.
- Os gráficos seguem o skill dataviz, que está em `C:/Users/manel/AppData/Local/Temp/claude/bundled-skills/2.1.347/3a8db670ac4098ba71df2909d6081b80/dataviz/SKILL.md`. As regras são:
  - uma só escala;
  - legenda quando há mais de uma série;
  - a cor nunca é o único sinal;
  - a cor do texto vem das variáveis de texto;
  - *tooltip* ao passar o dedo ou o rato;
  - modo escuro;
  - um resumo em texto para leitores de ecrã (`aria-label` ou texto `sr-only`).
- O telemóvel vem primeiro: tudo tem de caber a 375 px sem scroll horizontal.
- Os ficheiros ficam com menos de cerca de 450 linhas.
- A app chama-se **Prumo** ("Prumo — a tua vida em ordem"). A chave do localStorage `calorias-orcamento-state-v2` **não** muda.
- As decisões finais estão na secção "Decisões finais" no fim do spec e nos passos "Ajustes finais" de cada task. Esses passos prevalecem sobre os outros passos da mesma task.

## Review Focus
1. Publicar uma versão nova enquanto há pessoas com a app aberta: quem está online tem de receber os ficheiros novos no próximo carregamento, e nunca pode ficar preso numa versão antiga.
2. Um calendário do Google com aulas semanais (RRULE), com uma semana cancelada (EXDATE) e uma aula mudada (RECURRENCE-ID) tem de mostrar exatamente as ocorrências reais.
3. Links maliciosos: `https://127.0.0.1/`, `https://[::1]/`, `https://169.254.169.254/`, `https://10.0.0.5/`, `http://…`, `https://user:pw@host/`, e um redirecionamento para um destes. Todos têm de ser recusados.
4. Um gasto do Carro registado também à mão em Transportes: o interruptor "Contar gastos do Carro" tem de evitar a contagem a dobrar, e o número principal tem de bater com a soma das barras.
5. Mês sem dados e meses com 28, 29, 30 ou 31 dias: o ritmo do mês e os 6 meses não podem dar NaN nem dividir por zero.

---

### Task 1: App instalável (PWA)

**Files:**
- Create: `manifest.webmanifest`, `sw.js`, `icons/icon.svg`, `js/pwa.js`, `tests/sw.test.js`
- Modify: `index.html` (head e registo), `js/main.js` (chamar `initPwa()`)

**Interfaces:**
- Produces: `initPwa()` em `js/pwa.js`. `sw.js` exporta, através de `self`, uma constante `PRECACHE` (array de caminhos relativos), lida pelo teste com regex.

- [ ] **Step 1: teste.** `tests/sw.test.js` lê `sw.js` como texto e extrai os itens de `const PRECACHE = [ ... ]`. Verifica que:
  - todos os `.js` em `js/` (recursivo) estão lá como `./js/...`;
  - também estão `./`, `./index.html`, `./styles.css` e `./manifest.webmanifest`;
  - todos os itens começam por `./` ou `https://cdn.jsdelivr.net/`.
- [ ] **Step 2:** correr `npm test` e ver o teste falhar.
- [ ] **Step 3:** escrever `manifest.webmanifest` conforme o spec:
  - `background_color` e `theme_color` vêm das variáveis do tema claro em `styles.css`;
  - os ícones são `icons/icon-192.png`, `icons/icon-512.png` e `icons/icon-maskable-512.png`.
- [ ] **Step 4:** escrever `icons/icon.svg`:
  - quadrado 512×512 com cantos arredondados, no azul da marca (o mesmo gradiente do `.brand` "C€");
  - texto branco "C€" em negrito, centrado;
  - a versão maskable tem a área de segurança a 80 %.

  Os PNG são gerados pelo controller; não é preciso gerá-los.
- [ ] **Step 5:** escrever `sw.js` com:
  - `CACHE = "calorias-shell-v1"` e `PRECACHE` (shell e os 3 URLs CDN exatos de `index.html`);
  - `install`: pré-carrega tudo e não chama `skipWaiting`;
  - `activate`: apaga as caches antigas e chama `clients.claim()`;
  - `fetch`, só para GET:
    - mesma origem: *network-first* com 4 s de limite, atualizando a cache; se falhar, usa a cache, e uma navegação cai em `./index.html`;
    - URLs que começam por `https://cdn.jsdelivr.net/`: *cache-first*;
    - tudo o resto: não intercetar;
  - `message` `"skipWaiting"` → `self.skipWaiting()`.
- [ ] **Step 6:** fazer `js/pwa.js` `initPwa()`:
  - regista `./sw.js` se houver `serviceWorker`;
  - quando há um `waiting` (ao arrancar ou em `updatefound` → `installed` com controller), mostra `showToast("Nova versão disponível.", { actionLabel: "Atualizar", onAction: () => waiting.postMessage("skipWaiting") })`;
  - em `controllerchange` recarrega uma única vez (guarda booleana);
  - os erros vão para `console.warn` sem dados.
- [ ] **Step 7:** no `index.html`:
  - `<link rel="manifest" href="manifest.webmanifest">`;
  - `<meta name="theme-color">`;
  - `<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`;
  - `<meta name="apple-mobile-web-app-capable" content="yes">`.

  No `main.js`, chamar `initPwa()` no arranque.
- [ ] **Step 8:** correr `node --check` nos ficheiros e `npm test`; tudo tem de passar.
- [ ] **Step 9:** commit "PWA: app instalável e a funcionar offline".

- [ ] **Ajustes finais (prevalecem):**
  - **Nome Prumo:**
    - `<title>Prumo</title>`;
    - os dois `<h1>` dizem "Prumo";
    - o `.brand` deixa de ter o texto "C€" e passa a ter o símbolo novo (SVG inline do ícone, com 40 px);
    - `meta description`: "Prumo — a tua vida em ordem: calorias, agenda, carro e dinheiro.";
    - no manifesto, `name` é "Prumo — a tua vida em ordem" e `short_name` é "Prumo".
  - **Ícone:** em vez do "C€", `icons/icon.svg` é exatamente:
    ```svg
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#1E56C8"/><path d="M36 66 V18 H54 a18 18 0 0 1 0 36 H46" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M57 27 a12 12 0 0 1 2 22" fill="none" stroke="#8FD3FF" stroke-width="7" stroke-linecap="round"/><path d="M36 70 C29 78 29 87 36 87 C43 87 43 78 36 70 Z" fill="#8FD3FF"/></svg>
    ```
    `icons/icon-maskable.svg` tem o mesmo desenho, com o fundo `#1E56C8` sem cantos arredondados e o símbolo a 80 % ao centro (`<g transform="translate(10 10) scale(0.8)">`).
  - **CSP:** um `<meta http-equiv="Content-Security-Policy">` logo a seguir ao charset, com:
    `default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://esm.sh https://unpkg.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://agmoetqqqucrtmzuuluv.supabase.co wss://agmoetqqqucrtmzuuluv.supabase.co https://world.openfoodfacts.org https://cdn.jsdelivr.net https://esm.sh https://unpkg.com; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
    Confirmar com grep que não há scripts inline nem handlers `on*=` no HTML.
  - **Service worker:** os pedidos GET a `https://esm.sh/` e `https://unpkg.com/` também usam *cache-first* na mesma cache. O módulo do supabase-js vem do esm.sh e é preciso para arrancar offline.

### Task 2: Leitor iCal para qualquer calendário

**Files:**
- Modify: `supabase/functions/horario/ics.js`, `tests/ics.test.js`
- Create: `tests/fixtures/google-exemplo.ics`, que é sintético e não tem dados reais

**Interfaces:**
- Produces: `parseIcs(text, { now = new Date() } = {})` → eventos `{uid, title, start, end, location, type, allDay}`. `allDay` é sempre booleano. Os eventos que não se repetem não são filtrados pela janela; as repetições só se expandem entre `now − 60 dias` e `now + 365 dias`. O total máximo é 5000, ordenado por `start`.

- [ ] **Step 1: fixture.** Criar `google-exemplo.ics`, com `X-WR-TIMEZONE:Europe/Lisbon`, e nele:
  - (a) "Matemática", com `DTSTART;TZID=Europe/Lisbon:20260105T090000`, `DTEND;TZID=Europe/Lisbon:20260105T103000`, `RRULE:FREQ=WEEKLY;COUNT=4`, `EXDATE;TZID=Europe/Lisbon:20260112T090000` e `UID:mat@x`;
  - (b) uma exceção com `UID:mat@x`, `RECURRENCE-ID;TZID=Europe/Lisbon:20260119T090000` e `DTSTART;TZID=Europe/Lisbon:20260119T140000` (+1h30), com o SUMMARY "Matemática (sala nova)";
  - (c) "Feriado", com `DTSTART;VALUE=DATE:20260120` e `DTEND;VALUE=DATE:20260121`;
  - (d) "Cancelado", com `STATUS:CANCELLED`;
  - (e) "Reunião", com `DTSTART;TZID=Europe/Lisbon:20260701T100000` (verão, UTC+1);
  - (f) "Ginásio", com `DTSTART:20260106T180000` (hora flutuante), `RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20260115T235959Z`;
  - (g) um evento IPLeiria em UTC, como os de hoje.
- [ ] **Step 2: testes**, com `now = new Date("2026-01-10T12:00:00Z")`. Os valores pedidos são exatos:
  - Matemática tem as ocorrências `2026-01-05T09:00:00.000Z` e `2026-01-26T09:00:00.000Z`, e a exceção `2026-01-19T14:00:00.000Z` com o título "Matemática (sala nova)". A ocorrência de 12/01 não existe e a das 09:00 de 19/01 também não.
  - Feriado tem `allDay === true`, `start === "2026-01-20"` e `end === "2026-01-21"`.
  - Cancelado não aparece.
  - Reunião tem `start === "2026-07-01T09:00:00.000Z"`.
  - Ginásio tem 4 ocorrências, a 06, 08, 13 e 15 de janeiro, às `18:00:00.000Z` (Lisboa no inverno é UTC+0).
  - Os testes antigos da fixture IPLeiria continuam a passar, e todos os eventos têm `allDay === false`.
  - Um `RRULE:FREQ=DAILY` sem fim, com início a 2025-01-01, gera no máximo as ocorrências da janela e nunca mais de 5000.
- [ ] **Step 3:** correr os testes e vê-los falhar.
- [ ] **Step 4:** implementar. A conversão de TZID usa `Intl.DateTimeFormat(…, { timeZone })` para calcular o desvio: assume-se UTC, mede-se o desvio da zona nesse instante e corrige-se, repetindo uma vez por causa da hora de verão. Um TZID desconhecido é tratado como Europe/Lisbon. As propriedades com parâmetros guardam também os parâmetros, porque é preciso o TZID e o `VALUE=DATE` de cada uma. Se uma propriedade se repetir, ficam todas as linhas de `EXDATE`.
- [ ] **Step 5:** correr os testes e vê-los passar.
- [ ] **Step 6:** commit "Horário: ler calendários com repetições e fusos".

### Task 3: Link de qualquer calendário (app, SQL e função)

**Files:**
- Create: `supabase/functions/horario/safeUrl.js`, `tests/safeUrl.test.js`, `supabase/migrations/20261216130000_timetable_any.sql`
- Modify: `supabase/functions/horario/index.js`, `js/agenda/timetable.js`, `js/agenda/settingsUI.js` (texto de ajuda), `js/state.js` (guardar `allDay` nos eventos), `js/agenda/calendarUI.js` (`allDay`)

**Interfaces:**
- Produces:
  - `isSafeFeedUrl(url: string) → boolean`, puro, sem imports;
  - `normalizeFeedUrl(input) → string|null`, em `js/agenda/timetable.js`, que faz trim, converte `webcal://` para `https://` e devolve null se não for válido;
  - `isValidTimetableUrl` passa a usar `normalizeFeedUrl`.

- [ ] **Step 1: testes de `isSafeFeedUrl`.**
  - Dão true: `https://calendar.google.com/calendar/ical/x/basic.ics`, `https://outlook.office365.com/owa/calendar/a/b/calendar.ics` e `https://inforestudante.ipleiria.pt/nonio/x`.
  - Dão false:
    - `http://calendar.google.com/a`;
    - `https://user:pw@calendar.google.com/a`;
    - `https://calendar.google.com:8443/a`;
    - `https://localhost/a` e `https://foo.localhost/a`;
    - `https://printer.local/a` e `https://x.internal/a`;
    - `https://127.0.0.1/a`, `https://10.0.0.5/a`, `https://172.16.0.1/a`, `https://172.31.255.255/a` e `https://192.168.1.1/a`;
    - `https://169.254.169.254/a`, `https://100.64.0.1/a` e `https://0.0.0.0/a`;
    - `https://[::1]/a`, `https://[fd00::1]/a`, `https://[fe80::1]/a` e `https://[::ffff:127.0.0.1]/a`;
    - `https://2130706433/a`, que é 127.0.0.1 em decimal: um host só com dígitos é recusado;
    - `notaurl` e `""`.
  - `normalizeFeedUrl`:
    - `"webcal://calendar.google.com/x.ics"` → `"https://calendar.google.com/x.ics"`;
    - `"  https://a.pt/x.ics "` → `"https://a.pt/x.ics"`;
    - `"http://a.pt/x"` → null;
    - uma string com 2001 caracteres → null.
- [ ] **Step 2:** correr os testes e vê-los falhar.
- [ ] **Step 3:** implementar `safeUrl.js` com `new URL()`, `hostname` em minúsculas e sem `[]`. Recusar:
  - IPv4 em 10/8, 127/8, 0/8, 169.254/16, 172.16/12, 192.168/16 e 100.64/10;
  - IPv6 `::1`, `::`, `fc00::/7`, `fe80::/10` e `::ffff:` mapeado;
  - hosts só com dígitos ou hex.

  Implementar também `normalizeFeedUrl` em `timetable.js`.
- [ ] **Step 4:** em `index.js`:
  - trocar a verificação `PREFIXO` por `isSafeFeedUrl`;
  - fazer um ciclo `fetch(url, { redirect: "manual" })` com até 3 saltos; cada `Location` é resolvido contra o URL atual e validado com `isSafeFeedUrl`, e se falhar a resposta é `502 upstream_failed`;
  - os logs nunca levam o URL.
- [ ] **Step 5:** escrever a migração: `create or replace function set_timetable_url` igual à atual, mas com a regex `'^https://'` e `length(p_url) <= 2000`. É aplicada pelo controller.
- [ ] **Step 6:** `validateAgenda` passa a guardar `allDay` como booleano nos eventos do horário. Em `timetableEvents()`:
  - se `allDay`, envia `{ allDay: true, start: t.start, end: t.end || null }`;
  - se não, mantém o comportamento atual.

  Na `settingsUI`, a etiqueta passa a ser "Link do calendário (iCal)" e a ajuda diz: "Google Calendar: Definições → o teu calendário → Endereço secreto em formato iCal. Outlook: Calendário → Partilhar → Publicar → ICS. Inforestudante: link de sincronização do horário."
- [ ] **Step 7:** correr `npm test` e `node --check` nos ficheiros; tudo tem de passar. Confirmar com grep que nenhum log contém `url`.
- [ ] **Step 8:** commit "Horário: aceitar o link de qualquer calendário com proteção".

- [ ] **Ajustes finais (prevalecem):**
  - **Migração:**
    - `set_timetable_url` aceita a regex `'^https://'` com `length(p_url) <= 2000`;
    - `alter table timetable_sources add column last_fetch_at timestamptz null`.
  - **`index.js` – limite de pedidos:** se passaram menos de 30 s desde `last_fetch_at`, responde `429 {"error":"too_many_requests"}` sem pedir o feed. Se não, grava `last_fetch_at = now()` antes do fetch.
  - **`index.js` – DNS:** antes de cada salto, se `typeof Deno?.resolveDns === "function"`:
    - resolve A e AAAA (o erro de um dos tipos é ignorado, mas se não houver nenhum IP a resposta é 502);
    - recusa com 502 se algum IP for privado;
    - usa `isPrivateIp(ip)`, exportado por `safeUrl.js`. Testes: `isPrivateIp("10.1.2.3")` dá true, `isPrivateIp("8.8.8.8")` false, `isPrivateIp("::1")` true e `isPrivateIp("2606:4700::1")` false.
  - **App:** a resposta 429 mostra "Tenta de novo daqui a pouco." e não apaga o horário guardado.

### Task 4: Dados do Dinheiro (modelo, estado e sincronização)

**Files:**
- Create: `supabase/migrations/20261216140000_money.sql`, `js/money/moneyModel.js`, `js/money/moneyState.js`, `tests/moneyModel.test.js`
- Modify: `js/state.js`, `js/supabase/dataService.js`, `js/sync/merge.js`, `tests/merge.test.js`

**Interfaces:**
- Produces:
  - **`moneyModel.js`**:
    - `EXPENSE_CATEGORIES` e `INCOME_CATEGORIES`, cada um `[{ id, label, icon }]` com os valores exatos do spec;
    - `normalizeTransaction`, `normalizeBudget`, `normalizeGoal`, que devolvem null se forem inválidos;
    - `transactionToRow`/`rowToTransaction`, `budgetToRow`/`rowToBudget` e `goalToRow`/`rowToGoal`.

    O modelo de um movimento é `{id, kind, amount, category, date, note}`, o de um orçamento é `{category, limit}` e o de um objetivo é `{id, name, target, saved, deadline, position}`. A categoria tem de pertencer à lista do tipo, e os valores são arredondados a 2 casas.
  - **`moneyState.js`**:
    - `addTransaction`, `updateTransaction(id, patch)`, `removeTransaction(id)` → movimento, e `restoreTransaction`;
    - `setBudget(category, limit|null)`: com null apaga, e o orçamento é identificado por (user_id, category);
    - `addGoal`, `updateGoal`, `removeGoal` → objetivo, `restoreGoal` e `addToGoal(id, amount)`;
    - `setMoneyMonth(ym)` e `setAutoSource(source, on)`, só do dispositivo;
    - `mergeRemoteMoney(remote, userId, ownerIsNull)`.
  - **`state.money`** = `{ transactions, budgets, goals, month: "YYYY-MM", auto: { diary: true, car: true } }`.

- [ ] **Step 1: migração.** As 3 tabelas do spec e:
  - RLS "own" com `(select auth.uid()) = user_id`;
  - índices em user_id;
  - em `money_budgets`, a chave primária é `(user_id, category)`;
  - todos os checks dos limites do spec.

  É aplicada pelo controller.
- [ ] **Step 2: testes do modelo.** Um movimento:
  - é válido com `{kind:"expense", amount:"12,5", category:"lazer", date:"2026-12-10"}` e fica com `amount` 12.5;
  - é inválido com 0.004, com a categoria "salario" em `kind` "expense", e com nota de 201 caracteres;
  - o caminho row ↔ modelo dá o mesmo resultado.

  Um orçamento com limite 0 é inválido. Um objetivo com `saved > target` é válido (poupou mais do que o objetivo), mas com nome vazio é inválido.
- [ ] **Step 3:** implementar `moneyModel` e `moneyState` seguindo `js/car/carState.js` e `carModel.js`.
- [ ] **Step 4:** em `state.js`:
  - `validateMoney` com valores por omissão (o mês é o atual);
  - `mergeRemoteState` faz o merge do money no mesmo commit que o ownerId, como no car;
  - `resetLocalData` limpa o money.
- [ ] **Step 5:** em `dataService.js`:
  - as funções de sincronização das 3 tabelas;
  - em `UPSERT_CONFLICT`, `money_transactions:"id"`, `money_budgets:"user_id,category"` e `money_goals:"id"`;
  - o delete de um orçamento faz `.eq("category", …)` (o delete genérico usa `id`, por isso tem de se acrescentar um caso por tabela);
  - `fetchRemoteState` devolve também o money.
- [ ] **Step 6:** em `merge.js`, `mergeMoneyData` usa `mergeCollection` para movimentos e objetivos, e para orçamentos a chave é `category`. Juntar 2 testes ao `merge.test.js`: um orçamento local pendente vence o remoto, e um orçamento remoto apagado desaparece se não estiver pendente.
- [ ] **Step 7:** correr `npm test` e `node --check` nos ficheiros; tudo tem de passar.
- [ ] **Step 8:** commit "Dinheiro: dados, sincronização e merge".

- [ ] **Ajustes finais (prevalecem):**
  - Os interruptores automáticos ficam **na conta**, e não no dispositivo. A migração desta task acrescenta a `user_settings` as colunas `money_auto_diary` e `money_auto_car` (boolean not null default true).
  - `settingsToRow`/`rowToSettings` mapeiam `moneyAutoDiary`/`moneyAutoCar`; quando o valor falta, fica true.
  - `setAutoSource(source, on)` altera as settings e sincroniza-as pelo caminho que as settings já usam.
  - `state.money.auto` deixa de existir: o valor lê-se de `state.agenda.settings.moneyAutoDiary` e `state.agenda.settings.moneyAutoCar`.
  - Juntar um teste aos mappers para confirmar que, sem as colunas, o valor é true.

### Task 5: Cálculos do Dinheiro (puros)

**Files:** Create `js/money/moneyCalc.js`, `tests/moneyCalc.test.js`

**Interfaces:**
- Consumes: os modelos da Task 4, os itens do Diário `{date, price}`, e os abastecimentos `{date, total}` e despesas do Carro `{date, amount}`.
- Produces:
  - `autoExpenses({ items, refuels, carExpenses, auto }, ym)` → `[{ source:"diary"|"car", category, amount, date }]`, agrupado por dia e fonte, só com valores > 0;
  - `monthSummary(transactions, autoList, ym)` → `{ income, expense, balance }`;
  - `byCategory(transactions, autoList, budgets, ym)` → `[{ category, label, icon, amount, limit|null, over:boolean }]`, ordenado por amount desc e só com amount > 0. As categorias com orçamento e 0 gasto também aparecem, no fim.
  - `paceSeries(transactions, autoList, budgets, ym, today)` → `{ days:[1..n], cumulative:[…], ideal:[…]|null, diff:number|null }`. O cumulative vai só até hoje, se for o mês atual; o ideal é `totalBudget × d / n`; o diff é `cumulativeHoje − idealHoje`.
  - `lastMonths(transactions, autoList, endYm, count = 6)` → `[{ ym, income, expense }]`.
  - `goalProgress(goal)` → `{ pct (0..100, capped), remaining (≥0) }`.

- [ ] **Step 1: testes com valores exatos.**
  - `ym "2026-12"`, com Diário 3,20 € no dia 10 e 2,30 € no dia 10, Carro 50 € no dia 11, `auto {diary:true, car:false}`. Dá um único item `{source:"diary", category:"alimentacao", amount:5.5, date:"2026-12-10"}`.
  - `monthSummary` com uma receita de 600 €, uma despesa de lazer de 30 € e os automáticos acima dá `{ income:600, expense:35.5, balance:564.5 }`.
  - `byCategory` com o orçamento de lazer a 20 € dá lazer `{amount:30, limit:20, over:true}`, primeiro, e alimentação 5.5 com `limit` null.
  - `paceSeries` em `"2026-02"` com `today "2026-02-14"`, orçamento total 280 € e despesas de 10 € por dia até 14 dá n = 28, `cumulative.length === 14`, `ideal[13] === 140`, `diff === 0`. Sem orçamentos, `ideal` e `diff` são null.
  - `lastMonths` com `endYm "2026-01"` e `count` 3 dá os ym `["2025-11","2025-12","2026-01"]`.
  - `goalProgress({target:500, saved:620})` dá `{pct:100, remaining:0}`. Num mês sem nada dá zeros, sem NaN.
- [ ] **Step 2:** correr os testes e vê-los falhar. **Step 3:** implementar. **Step 4:** vê-los passar.
- [ ] **Step 5:** commit "Dinheiro: cálculos do mês, ritmo e objetivos".

### Task 6: Separador Dinheiro (ecrã e formulários)

**Files:**
- Create: `js/money/moneyUI.js`, `js/money/moneyModals.js`, `js/money/moneyFormat.js` (se for preciso)
- Modify: `index.html` (`#moneyView`, botão `data-view="moneyView"` "💶 Dinheiro", diálogos `#moneyTxModal`, `#moneyBudgetModal` e `#moneyGoalModal`), `js/main.js` (`init` e `showMoney`), `styles.css` (navegação com 5 botões e `money-*`)

**Interfaces:**
- Consumes: as Tasks 4 e 5, `createDialog` de `js/car/dialogs.js`, os padrões de `el()` e dos formatadores de `js/car/carFormat.js` (reutilizar, sem copiar), e `showToast`.
- Produces:
  - `showMoney()` e `init()` em `moneyUI.js`;
  - um ponto vazio `renderMoneyCharts(container, data)` que a Task 7 preenche, chamado com o separador visível.

- [ ] **Step 1:** fazer o ecrã, de cima para baixo:
  - o seletor de mês (‹ mês ano ›);
  - o número principal, com o texto exato do spec (positivo "Sobram X", negativo "Gastaste mais X do que recebeste", e o tom de aviso usa ícone e texto);
  - os mosaicos Entrou e Saiu;
  - `<div id="moneyCharts">`;
  - os objetivos;
  - os movimentos do mês agrupados por dia, com as linhas automáticas "🍽️ Alimentação do Diário · Automático" e "🚗 Carro · Automático", que ao tocar abrem o separador de origem;
  - os botões "+ Despesa", "+ Receita" e "Orçamento", e os interruptores "Contar gastos do Diário" e "Contar gastos do Carro".
- [ ] **Step 2:** fazer os formulários:
  - **movimento:** tipo (Despesa ou Receita, que troca as categorias), valor, categoria, data (hoje por omissão) e nota; apagar com toast "Anular";
  - **orçamento:** um campo por categoria de despesa, em que vazio apaga;
  - **objetivo:** nome, meta, já poupado e data opcional; apagar com "Anular";
  - **"+ Adicionar" no objetivo:** pede o valor no próprio cartão.

  Fazem validação inline (`role="alert"`) e o foco volta ao botão de origem por `data-key`.
- [ ] **Step 3:** navegação com 5 botões a 375 px sem quebrar (etiquetas compactas, como no CSS atual a ≤540px). Focar na ordem certa.
- [ ] **Step 4:** correr `node --check` e `npm test`, e confirmar com grep que todos os ids consultados no JS existem em `index.html`.
- [ ] **Step 5:** commit "Dinheiro: separador, movimentos, orçamento e objetivos".

- [ ] **Ajustes finais (prevalecem):** cada interruptor leva uma frase de explicação:
  - "As compras com preço no Diário já contam em Alimentação. Desliga se as escreves à mão aqui."
  - "Os abastecimentos e despesas do Carro já contam em Transportes. Desliga se os escreves à mão aqui."

### Task 7: Gráficos do Dinheiro

**Files:** Create `js/money/moneyCharts.js`; Modify `js/money/moneyUI.js` e `styles.css`

**Interfaces:** Consumes `byCategory`, `paceSeries`, `lastMonths` e o global `Chart`. Produces `renderMoneyCharts(container, data)` e `destroyMoneyCharts()`.

- [ ] **Step 1:** ler o skill dataviz (`SKILL.md`, `references/choosing-a-form.md`, `marks-and-anatomy.md`, `anti-patterns.md` e `palette.md`) e aplicá-lo.
- [ ] **Step 2: "Para onde foi o dinheiro".**
  - Barras horizontais, com uma só cor (a identidade é a categoria e está na etiqueta do eixo, com o ícone).
  - O valor em texto no fim da barra.
  - Se houver limite, uma marca vertical fina do limite e o texto "de 150 €".
  - Acima do limite, a barra fica na cor de aviso e o texto ganha "⚠️ acima do orçamento".
  - A altura é proporcional ao número de categorias.
  - Tocar numa barra filtra a lista do mês por essa categoria, e há um botão "Mostrar tudo".
- [ ] **Step 3: "Ritmo do mês".**
  - A linha do acumulado tem 2 px.
  - A linha do ideal é tracejada, numa cor neutra, e só aparece se houver orçamento.
  - Por cima vai a frase "Vais 12,00 € abaixo do ritmo" ou "Vais 12,00 € acima do ritmo", com 2 casas e o valor absoluto.
  - O *tooltip* mostra o dia.
- [ ] **Step 4: "Últimos 6 meses".** Barras agrupadas de Entrou e Saiu, em 2 cores categóricas validadas com `node <dataviz>/scripts/validate_palette.js "<hex1>,<hex2>" --mode light` e também com `--mode dark --surface <superfície escura>`. Levam legenda.
- [ ] **Step 5:** os gráficos são:
  - destruídos antes de serem recriados;
  - desenhados só com `#moneyView` visível;
  - redesenhados quando o tema muda;
  - coloridos com cores lidas das variáveis CSS.

  Cada gráfico tem um resumo em texto para leitores de ecrã. Com o mês vazio aparece "Ainda não há movimentos neste mês."
- [ ] **Step 6:** correr `node --check` e `npm test`. Guardar o resultado do validador no relatório.
- [ ] **Step 7:** commit "Dinheiro: gráficos do mês, ritmo e 6 meses".
