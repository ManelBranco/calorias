# Agenda — design

Data: 2026-12-13 · Estado: rascunho para aprovação

## Intenção e porquê

O Manel é estudante de Engenharia Informática (IPLeiria) e quer que esta webapp,
hoje um diário de calorias e gastos, se torne a sua app pessoal de organização:
um projeto próprio, que funcione a sério no dia a dia e que sirva de portefólio.
A parte de calorias fica exatamente como está. Este documento cobre o primeiro
projeto novo, a **Agenda**: um calendário interativo com o horário da escola,
tarefas, eventos, listas e uma sugestão de horas de sono.
A gestão de dinheiro é um projeto separado, a desenhar depois.

## Objetivos

1. **Calendário interativo** dentro da app (novo separador "Agenda"), com vista
   de semana e de mês, onde se adiciona algo tocando num dia/hora.
2. **Tarefas**: título, dia, hora opcional, marcar como feita.
3. **Eventos**: título, dia, hora de início e de fim.
4. **Horário da escola** importado automaticamente do link de sincronização do
   InforEstudante (feed iCalendar), sempre atualizado, só de leitura, com cor
   própria.
5. **Listas** para não esquecer: "Compras", "Não esquecer" e outras criadas pelo
   utilizador, com itens que se marcam.
6. **Sono** (só mostrar horas, sem alarme): para amanhã, "deita-te às X · acorda
   às Y", com definições configuráveis.
7. Tudo funciona **offline** e sincroniza com o Supabase como o resto da app.

## Não-objetivos

- Pôr alarmes no iPhone ou enviar notificações.
- Sincronizar com o Calendário da Apple ou o Google Calendar (nem ler nem
  escrever). Pode vir depois.
- Gestão de dinheiro (projeto seguinte).
- Mudar o comportamento da parte de calorias (exceto as duas correções da fase 0).

## Anti-objetivos (falha mesmo que "funcione")

- O link do horário aparecer no código, no repositório (é público no GitHub) ou
  passar por um serviço de terceiros. O link dá acesso ao horário e ao nome do
  aluno: é tratado como uma palavra-passe.
- Horas erradas por causa de fusos horários (o feed vem em UTC; Portugal muda de
  hora no verão). Uma aula às 10:00 tem de aparecer às 10:00 o ano todo.
- Perder tarefas/listas criadas offline ou ao trocar de conta (as regras de
  sincronização atuais têm de valer também aqui).

## Restrições

- **App estática** em JS puro com módulos ES, sem build, alojada no GitHub Pages.
  Bibliotecas por CDN com **versão exata fixada e SRI**, como o Chart.js.
- **Supabase** (projeto `agmoetqqqucrtmzuuluv`, região eu-west-1) é o único
  backend. Tabelas com RLS "cada um só vê o seu".
- O feed do IPLeiria **não envia cabeçalhos CORS**: o browser não o consegue ler.
  Verificado: resposta `application/ics`, sem `Access-Control-Allow-Origin`.
- Formato do feed (verificado no feed real): 146 `VEVENT` sem `RRULE` (cada aula
  é um evento), `DTSTART`/`DTEND` em UTC (`...Z`), `SUMMARY` do tipo
  `Aula - AMAT (TP2) - A.S2.14`, `LOCATION`, e `DESCRIPTION` com
  `Tipo de evento: Aula | Exame | Outra avaliação`. Há também eventos
  `Avaliação por inscrever - ...`.
- Interface em PT-PT, com o tema claro/escuro existente e o estilo atual
  (cartões, `styles.css`).

## Abordagens consideradas

**Ir buscar o horário**
- **Função Edge no Supabase (escolhida).** Guarda o link na conta do utilizador;
  a função vai buscar o feed no servidor e devolve os eventos à app. Sempre
  atualizado, link nunca exposto. Custo: uma peça a mais para manter.
- Importar o ficheiro .ics à mão: sem servidor, mas exige reimportar a cada
  mudança de sala/exame. Rejeitada.
- Proxy CORS público ou GitHub Action: expõem o link a terceiros ou no repositório
  público. Rejeitadas.

**Calendário interativo**
- **FullCalendar (escolhida).** MIT, por CDN como o Chart.js, já traz semana/mês,
  arrastar e mobile.
- Construir de raiz: muito mais trabalho e fonte principal de erros de datas.
  Rejeitada.

O Manel escolheu: função Edge + FullCalendar.

## O que o utilizador vê

Novo separador na barra de baixo: **Perfil · Diário · Agenda**.

```
  ◀  Semana 14–20 dez  ▶          [Semana | Mês]
  Seg  08:00 AMAT · A.S2.14            (cor da escola)
       14:00 ☐ Comprar pão              (tarefa)
  Ter  10:00 PROG 1 · ...
  ─────────────────────────────────────
  😴 Amanhã: deita-te às 23:00 · acorda às 07:00
  [+ Tarefa]  [+ Evento]
  Listas: Compras (3) · Não esquecer (2)
```

- Tocar num dia/hora vazio abre o formulário de nova tarefa/evento já com esse
  dia/hora. Tocar numa tarefa/evento abre-o para editar ou apagar (com "Anular",
  como no diário). Arrastar um evento ou tarefa com hora muda a hora/dia.
- Aulas e avaliações: só leitura; tocar mostra título, sala e tipo. Avaliações e
  exames com cor/realce diferente das aulas.
- Tarefas sem hora aparecem na faixa "dia inteiro" do dia.
- Em ecrãs estreitos a vista de semana deve continuar utilizável (p.ex. vista de
  lista ou de 3 dias); a escolha concreta fica para o construtor.
- **Listas**: secção na Agenda com as listas; abrir uma mostra os itens com caixa
  de marcar, campo para adicionar, apagar item, limpar marcados. "Compras" e
  "Não esquecer" existem desde o início; o utilizador pode criar, renomear e
  apagar listas.
- **Definições da Agenda** (no Perfil ou num botão ⚙ na Agenda):
  - link do horário (campo de texto; mostrado mascarado depois de guardado,
    com "Substituir" e "Remover");
  - horas de sono (por omissão 8 h; passos de 15 min; 4–12 h);
  - tempo para te despachares e chegares à escola (por omissão 60 min);
  - hora de deitar nos dias sem aulas (sem valor por omissão: a app pede-a).

## Regras

**Sono (para "amanhã" a partir do dia atual)**
- *Decisão do Claude:* o "dia atual" para o sono muda às **04:00**, não à
  meia-noite. Às 00:30 de terça ainda é "a noite de segunda", por isso o cartão
  mostra o plano para as aulas de terça. Se a hora de deitar já passou, o cartão
  continua a mostrar as horas, com a indicação "já passou".
- Primeira atividade escolar de amanhã = o evento do horário que começa mais cedo
  nesse dia, contando aulas, exames e outras avaliações, mas **não** os
  "Avaliação por inscrever".
- Se houver: acordar = início − tempo para despachar; deitar = acordar − horas de
  sono.
- Se não houver: deitar = hora fixa dos dias sem aulas; acordar = deitar + horas
  de sono. Se essa hora ainda não estiver definida, o cartão pede para a definir.
- Sem link do horário configurado: o cartão explica que é preciso configurá-lo
  (e, em modo sem conta, que é preciso entrar na conta para importar o horário).
- Horas mostradas em hora local de Portugal (a do dispositivo).

**Horário**
- A app pede o horário à função ao abrir a Agenda, se a cópia local tiver mais
  de 1 hora, e com um botão "Atualizar". Mostra sempre a cópia local primeiro.
- Se a função falhar, usa a cópia local e mostra "Horário de <data/hora>".
- Ao terminar sessão a cópia do horário é apagada com os restantes dados locais.

## Modo sem conta (decisão do Claude)

A Agenda funciona sem conta como o diário: tarefas, eventos, listas e definições
do sono ficam só no dispositivo e são enviadas no primeiro login (mesmas regras
de merge que os alimentos). O horário da escola é a única parte que exige conta,
porque precisa da função no servidor; sem conta, a secção do horário mostra
"Entra na tua conta para importar o horário" e o sono usa a hora fixa dos dias
sem aulas.

## Dados (Supabase, todas com RLS `auth.uid() = user_id`)

- `user_settings`: `user_id` (PK, FK auth.users), `timetable_url` text null,
  `sleep_minutes` int default 480, `prep_minutes` int default 60,
  `free_day_bedtime` time null, `default_lists_created` bool default false,
  `updated_at`. As definições do sono também existem localmente (como o perfil)
  e sincronizam pela fila.
  O `timetable_url` **nunca** é devolvido pela listagem normal à app depois de
  guardado (a app só precisa de saber se existe) — o construtor decide como
  (vista, coluna separada ou só escrita).
- `agenda_entries`: `id` uuid, `user_id`, `kind` ('task'|'event'), `title`,
  `entry_date` date, `start_time` time null, `end_time` time null, `done` bool,
  `notes` text null, `created_at`, `updated_at`.
  Eventos exigem início e fim; tarefas podem não ter hora.
  Datas e horas guardadas **em hora local** (como `items.consumed_date`), sem fuso.
- `lists`: `id`, `user_id`, `name`, `slug` text null, `position`,
  `created_at`; único em `(user_id, slug)` quando `slug` não é nulo.
  *Decisão do Claude* sobre as listas por omissão: "Compras" e "Não esquecer"
  têm `slug` `compras` e `nao_esquecer`. São criadas uma única vez por conta
  (ou por dispositivo em modo sem conta), marcando
  `user_settings.default_lists_created`. No merge, uma lista por omissão local
  que ainda não foi sincronizada junta-se à lista remota com o mesmo `slug`
  (os itens passam para ela), por isso nunca ficam duas "Compras". Se o
  utilizador apagar uma lista por omissão, ela não volta.
- `list_items`: `id`, `list_id` (FK lists, cascade), `user_id`, `text`, `done`,
  `position`, `created_at`.

Na app, estas entidades entram no `state.js` e na fila de sincronização
(`dataService.js`) com as mesmas regras já existentes: alteração local primeiro,
fila por conta, merge no login (dados de modo sem conta são enviados; apagados
noutro dispositivo desaparecem), limpeza no logout.

## Função Edge `horario`

- Exige sessão (JWT do utilizador). Lê o `timetable_url` do próprio utilizador
  via RLS.
- Só aceita URLs `https://` de anfitriões numa lista permitida (inicialmente
  `inforestudante.ipleiria.pt`), com tempo limite e tamanho máximo de resposta.
- Faz o parse do iCalendar (linhas dobradas, escapes `\n` `\,`, datas UTC) e
  devolve JSON: `[{ uid, title, start, end, location, type }]` com `start`/`end`
  em ISO UTC e `type` ∈ `aula | exame | avaliacao | por_inscrever | outro`.
  `title` sem o prefixo "Aula - " e sem a sala (a sala vai em `location`).
- Nunca regista o link nos logs nem o devolve nas respostas de erro.
- O parser vive num módulo JS próprio, testável fora do Deno.

## Fase 0 — correções que vêm antes (encontradas ao ligar o Supabase)

1. **Perfil não sincroniza**: a tabela `profiles` usa `macro_plan` (e tem
   `theme`); a app envia `macroPlan`, por isso o upsert falha sempre. Mapear
   camelCase ↔ snake_case em ambos os sentidos.
2. **Peso duplicado**: `weight_history` não tem restrição única em
   `(user_id, log_date)`. Adicionar a restrição (limpando duplicados, se houver)
   e usar `onConflict: "user_id,log_date"` no upsert.
3. Favoritos e histórico continuam só locais neste projeto (fora de âmbito).

## Testes

- Funções puras (cálculo do sono, parser iCalendar com o formato real do
  IPLeiria incluindo mudança de hora de outubro, mapeamentos de dados) com
  testes automáticos que correm em Node sem browser (`node --test`).
- Fluxos no browser (adicionar/editar/apagar tarefa e evento, listas, sono,
  offline) verificados com a app a correr localmente (skill `webapp-testing`).
- O feed real nunca entra em ficheiros do repositório; testes usam um excerto
  anonimizado.

## Deixado ao construtor

- Versão exata do FullCalendar (a mais recente estável, fixada com SRI) e como
  o tematizar com as variáveis CSS existentes.
- Vista em ecrãs estreitos; organização de ficheiros (`agendaUI.js`, etc.).
- Como esconder o `timetable_url` da app depois de guardado.
- Layout visual detalhado (usar as skills `ui-ux-pro-max`/`frontend-design`
  dentro do estilo atual).
