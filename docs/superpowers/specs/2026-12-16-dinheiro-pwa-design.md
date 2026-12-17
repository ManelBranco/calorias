# Passo 1: app instalável, horário de qualquer calendário e separador Dinheiro

## Porquê
A app deixa de ser só pessoal e passa a poder ser usada por colegas e amigos, antes de qualquer
loja. Para isso tem de:
- instalar-se no telemóvel sem loja (PWA);
- aceitar o horário de qualquer escola ou calendário;
- ganhar a gestão de dinheiro, que é o pedido seguinte do utilizador.

O utilizador pediu gráficos intuitivos.

## Objetivos
1. **App instalável (PWA)**
   - Manifesto, ícones, ecrã inteiro e `theme-color`.
   - Abre sem internet.
   - Aviso "Nova versão disponível" com o botão "Atualizar".
2. **Horário de qualquer calendário iCal**
   - Aceita qualquer link `https://` ou `webcal://` (Google Calendar, Outlook, outras escolas). O do IPLeiria continua a funcionar.
   - O link continua secreto: a app só o escreve e só a função `horario` o lê.
3. **Separador "💶 Dinheiro"**
   - Movimentos: despesas e receitas.
   - Gastos automáticos do Diário e do Carro.
   - Resumo do mês, orçamento por categoria e objetivos de poupança.
   - Gráficos intuitivos.

## Fora de âmbito
Ligação ao banco, várias moedas, investimentos, movimentos recorrentes automáticos, lojas
(Play/App Store) e notificações push.

## Anti-objetivos
- O link do horário nunca aparece em código, logs, respostas de erro nem testes.
- A função não pode ser usada para pedir endereços internos (SSRF).
- O service worker nunca guarda em cache pedidos ao Supabase nem dados de utilizadores.
- Um gasto nunca conta a dobrar sem o utilizador saber.

## Abordagens consideradas
- **PWA.** Escolhida: *network-first* para os ficheiros da app, com cache como recurso offline.
  Garante que uma publicação nova chega sempre a quem está online. *Cache-first* com versão
  obrigava a mudar a versão em cada publicação, e se alguém se esquecesse os utilizadores ficavam
  presos numa versão antiga. Custo da escolha: um pouco mais de latência online, aceitável.
- **Dinheiro.** Escolhido: um separador próprio com tabelas próprias que lê os gastos do Diário e
  do Carro sem os copiar, porque copiar duplicava dados e conflitos. A alternativa de juntar tudo
  numa tabela de movimentos foi rejeitada, porque obrigava a migrar o Diário e o Carro.

## Desenho

### PWA
- `manifest.webmanifest`:
  - name "Calorias & Orçamento", short_name "Calorias";
  - `start_url` e `scope` "./", display "standalone";
  - cores iguais às do tema claro;
  - ícones PNG 192 e 512 (`any`) e 512 `maskable`.
- `apple-touch-icon` de 180 px e `meta theme-color`.
- `sw.js` na raiz, com âmbito "./".
  - **Ficheiros a pré-carregar:** o *app shell* (index.html, styles.css, todos os módulos em `js/`,
    o manifesto e os ícones) e os 3 scripts CDN com versão fixa.
  - **Pedidos GET da própria origem:** *network-first* com 4 s de limite. Em caso de falha usa a
    cache, e a navegação cai em `index.html`.
  - **Scripts CDN:** *cache-first*.
  - **Todo o resto** (Supabase, Open Food Facts, POST) não passa pela cache.
- Quando há um service worker novo à espera, aparece um toast "Nova versão disponível." com
  "Atualizar". Carregar envia `skipWaiting` e a página recarrega em `controllerchange`.
- Um teste garante que todos os ficheiros `.js` de `js/` estão na lista de pré-carregamento.

### Horário de qualquer calendário
- **Na app:**
  - aceita `https://…` e converte `webcal://` para `https://`, com o máximo de 2000 caracteres;
  - o texto de ajuda explica onde se encontra o link no Google Calendar ("endereço secreto em
    formato iCal") e no Outlook.
- **No SQL, `set_timetable_url`:** aceita `^https://` com o máximo de 2000 caracteres.
- **Na função `horario`:**
  - `isSafeFeedUrl(url)` é um módulo puro, testado em Node:
    - só `https:`, porta vazia ou 443, sem utilizador nem palavra-passe;
    - o host não pode ser um IP literal privado, de loopback, link-local, CGNAT ou IPv6 local, nem
      `localhost`, `*.local`, `*.internal` ou `*.localhost`;
  - segue até 3 redirecionamentos manualmente e valida cada `Location`;
  - mantém o limite de 10 s e 2 MB;
  - os erros continuam genéricos, sem o link.
- **Risco aceite:** um nome DNS público que resolva para um IP privado (DNS rebinding) não é
  verificado, porque a resolução DNS não está garantida no runtime.
- **O leitor iCal (`ics.js`) passa a suportar:**
  - `DTSTART;TZID=…`, convertido para UTC com Intl;
  - hora flutuante, tratada como Europe/Lisbon;
  - dia inteiro (`VALUE=DATE`), com `allDay: true`;
  - `RRULE`: FREQ DAILY, WEEKLY, MONTHLY ou YEARLY, com INTERVAL, COUNT, UNTIL e BYDAY em semanal;
  - `EXDATE`;
  - `RECURRENCE-ID`, em que a exceção substitui a ocorrência;
  - `STATUS:CANCELLED`, que é ignorado.
- **Limites do leitor:** só expande ocorrências entre 60 dias atrás e 365 dias à frente, com o
  máximo de 5000 eventos.
- **Tipos de evento:** a deteção do IPLeiria mantém-se. Os outros calendários ficam como "outro".
- **Na app:** o calendário mostra os eventos de dia inteiro como `allDay`, e a validação local
  guarda `allDay`.

### Dinheiro
- **Tabelas, com RLS "own" como no Carro:**
  - `money_transactions`, com as colunas:
    - id;
    - user_id;
    - kind ('expense' ou 'income');
    - amount numeric(10,2), entre 0.01 e 1000000;
    - category, verificada contra a lista;
    - tx_date date;
    - note, até 200 caracteres;
    - updated_at.
  - `money_budgets`, com a chave (user_id, category), monthly_limit numeric(10,2) entre 0.01 e
    1000000, e updated_at.
  - `money_goals`, com as colunas:
    - id;
    - user_id;
    - name, de 1 a 40 caracteres;
    - target, entre 0.01 e 1000000;
    - saved, entre 0 e 1000000;
    - deadline date, opcional;
    - position;
    - updated_at.
- **Categorias:**
  - **Despesa:** alimentacao "Alimentação" 🛒, casa "Casa" 🏠, transportes "Transportes" 🚌,
    lazer "Lazer" 🎉, saude "Saúde" 💊, estudos "Estudos" 📚, compras "Compras" 🛍️,
    outros "Outros" 📦.
  - **Receita:** salario "Salário/Mesada" 💼, bolsa "Bolsa" 🎓, outros_receita "Outros" ➕.
- **Gastos automáticos (sem cópia, calculados):**
  - **Do Diário:** a soma de `price` dos alimentos, por data, entra em Alimentação.
  - **Do Carro:** o `total` dos abastecimentos e o `amount` das despesas de todos os carros
    entram em Transportes.
  - Cada fonte tem um interruptor, "Contar gastos do Diário" e "Contar gastos do Carro", ligado
    por omissão e guardado só no dispositivo.
  - Na lista do mês aparecem como linhas-resumo marcadas como "Automático", que levam ao
    separador de origem.
- **Ecrã do mês (‹ dezembro 2026 ›):**
  1. **Número principal:** "Sobram 230,50 €", ou "Gastaste mais 40,00 € do que recebeste" em tom
     de aviso. Por baixo, dois mosaicos: Entrou e Saiu.
  2. **"Para onde foi o dinheiro":**
     - barras horizontais por categoria, da maior para a menor, com o valor em texto;
     - se houver orçamento, uma marca do limite e o texto "de 150 €";
     - acima do limite, a barra fica em tom de aviso, com o ícone ⚠️ e o texto "acima do
       orçamento" (nunca só cor);
     - tocar numa barra filtra a lista por essa categoria.
  3. **"Ritmo do mês":**
     - uma linha com o gasto acumulado dia a dia;
     - se houver orçamento total, uma linha tracejada do ritmo ideal (orçamento × dia/dias do
       mês) e a frase "Vais 12 € abaixo do ritmo" ou "… acima do ritmo".
  4. **"Últimos 6 meses":** barras agrupadas de Entrou e Saiu por mês, com legenda.
  5. **Objetivos:** barra de progresso, "faltam 120 €", data-limite opcional e o botão
     "+ Adicionar" para somar ao valor poupado.
  6. **Movimentos do mês:** agrupados por dia, com as linhas automáticas. "+ Despesa" e
     "+ Receita" abrem o formulário, que tem os campos tipo, valor, categoria, data e nota, e
     permite apagar com "Anular".
- **Orçamentos:** o botão "Orçamento" abre um formulário com um valor por categoria de despesa.
  O total do orçamento é a soma desses valores.
- **Gráficos:**
  - seguem o skill dataviz: forma, cor validada, marcas finas, legenda quando há mais de uma
    série, *tooltip*, modo escuro e texto equivalente para leitores de ecrã;
  - usam o Chart.js que já está carregado;
  - só são desenhados com o separador visível e são redesenhados quando o tema muda.
- **Navegação:** 5 botões (Perfil, Diário, Agenda, Carro, Dinheiro), compactos até 540 px.
- **Sincronização:** igual ao Carro (outbox marcado com o utilizador, merge no login, offline).

## Deixado a quem constrói
Os ícones (o controller gera os PNG a partir de um SVG), os textos de ajuda e o espaçamento,
dentro dos padrões existentes.

## Decisões finais com o utilizador (2026-12-16)
- **Nome: "Prumo"**, com o subtítulo "a tua vida em ordem".
  - Muda o título da página, o `h1` das marcas, `name` e `short_name` no manifesto, e a descrição.
  - A chave do localStorage **não** muda (`calorias-orcamento-state-v2`).
- **Ícone: opção C.** P branco a traço com um arco azul-claro, sobre um quadrado azul `#1E56C8`
  com cantos arredondados, e uma gota (fio de prumo) azul-clara `#8FD3FF` como perna do P. O SVG
  exato está no plano (Task 1).
- **Gastos automáticos:** os interruptores ficam guardados **na conta**, em `user_settings`, com
  as colunas `money_auto_diary` e `money_auto_car`, booleanas, `default true`. Cada um tem uma
  frase de explicação.
- **Segurança extra:**
  - **CSP por `<meta>`:**
    - `script-src` limitado a 'self' e aos CDNs já usados (cdn.jsdelivr.net, esm.sh, unpkg.com);
    - `object-src 'none'` e `base-uri 'self'`;
    - `connect-src` só para o Supabase do projeto (https e wss), o Open Food Facts e os CDNs.
  - **Função `horario`:**
    - se `Deno.resolveDns` existir, resolve A e AAAA e recusa se algum IP for privado;
    - limite de 1 pedido por utilizador a cada 30 s, numa tabela separada, `timetable_fetch_log`, com a RPC atómica
      `claim_timetable_fetch`, que só o `service_role` pode executar (o limite sobrevive a remover e
      guardar de novo o link),
      com resposta `429 too_many_requests`;
    - continua a devolver só eventos lidos, nunca o corpo descarregado.
- **Service worker:** guarda também em *cache-first* os pedidos GET a `esm.sh` e `unpkg.com`, que
  têm versão fixa, para a app arrancar offline.
