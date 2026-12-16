# Separador Carro — design

Data: 16/12/2026 · Estado: aprovado pelo utilizador ("bora faz lá isso tudo que tínhamos falado")

## Intenção

Um separador "Carro" na webapp para gerir o carro do utilizador: a primeira coisa que aparece é o
próprio carro (foto dele, nome, ano, combustível, cor), com opção de trocar de carro (vários carros
por conta, para quem muda de carro ou para outros utilizadores). Por baixo: quilómetros, consumo real,
custo por km, gasto do mês, próximos prazos (inspeção, seguro, IUC, óleo), abastecimentos, outras
despesas, calculadora de viagens com divisão por boleias e gráficos. Os prazos e abastecimentos aparecem
também no calendário da Agenda. Ao mesmo tempo, os itens das listas da Agenda passam a poder ter dia e
hora e aparecem no calendário, e o calendário ganha botões para mostrar/esconder cada tipo.

## Objetivos

- Foto real do carro no topo (a do utilizador), guardada por conta no armazenamento privado do Supabase
  (pasta da conta, só o dono a vê), com cópia local para funcionar sem rede. Nunca no repositório.
- Matrícula visível por omissão; opção "Desfocar matrícula" (desligada) que desfoca uma zona escolhida.
- Enquadramento da foto escolhido pelo utilizador (ponto central).
- Vários carros por conta; um é o "carro mostrado" (escolha por dispositivo).
- Abastecimentos: data, hora (opcional), km do conta-quilómetros, litros, total €, depósito cheio (sim/não),
  posto (opcional). Preço/L calculado = total ÷ litros.
- Consumo real (L/100 km) pelo método de depósito cheio; custo por km de combustível; gasto do mês
  (combustível + despesas); km atuais.
- Despesas: seguro, IUC, inspeção, revisão, pneus, portagens, estacionamento, lavagem, reparação, outro.
- Lembretes calculados: inspeção (a partir da data da matrícula e da última inspeção), IUC (mês da
  matrícula), seguro (data de renovação anual), mudança de óleo (km). Link "Verificar na ASF".
- Calculadora de viagem: km, consumo (média real ou valor), preço/L (último abastecimento ou valor),
  portagens, nº de pessoas → litros, custo, custo por pessoa.
- Gráficos (Chart.js, já usado na app): gastos por mês (12 meses, combustível vs. outras despesas) e
  consumo por depósito.
- Calendário: abastecimentos (à hora, ou dia inteiro sem hora), despesas (dia inteiro), prazos (dia inteiro);
  itens de lista com data (à hora ou dia inteiro); chips "Aulas · Tarefas · Listas · Carro" para mostrar/esconder.
- Tudo offline-first, com a mesma fila por conta e o mesmo merge no login que o resto da app.

## Não-objetivos

- API pela matrícula (não há oficial gratuita; as comerciais enviariam a matrícula a terceiros).
- Preços de combustível automáticos (a DGEG não tem API pública documentada; integração exige acordo):
  usa-se o preço do último abastecimento e um link para o portal da DGEG.
- 360°/modelo 3D (fica para mais tarde, com fotos à volta do carro).
- Gestão de dinheiro geral (projeto à parte).

## Anti-objetivos

- A foto ou a matrícula a sair da conta do utilizador (repo, logs, serviços externos).
- Perder dados offline ou duplicar registos no login.
- Texto do utilizador por `innerHTML` sem escape.

## Abordagens consideradas

1. **Tabelas próprias + Storage privado (escolhida).** `cars`, `car_refuels`, `car_expenses` com RLS
   como as da Agenda; foto no bucket privado `car-photos` em `<user_id>/<car_id>.jpg`. Encaixa no padrão
   de fila/merge existente e cada dado tem validação no servidor.
2. Tudo num JSON em `user_settings`. Menos tabelas, mas sem validação, conflitos entre dispositivos
   resolvidos em bloco e a foto teria de ir em base64 para a BD (pesado).
3. Foto em base64 dentro da linha `cars`. Simples de sincronizar, mas linhas de centenas de KB em cada
   leitura inicial; o Storage é o sítio certo para ficheiros.

## Decisões

### Dados (Supabase, projeto agmoetqqqucrtmzuuluv)

- `cars`: id, user_id, make (1–40), model (1–60), year (1950–2100, null), fuel
  (`gasolina|gasoleo|gpl|eletrico|hibrido`), color (≤30, null), plate (≤12, null), registration_date (null),
  last_inspection_date (null), insurance_renewal_date (null), oil_interval_km (1000–50000, null),
  last_oil_km (null), initial_km (≥0, default 0), photo_version (texto, null), photo_settings (jsonb,
  default `{}`), position, created_at, updated_at.
- `car_refuels`: id, user_id, car_id (FK cascade), refuel_date, refuel_time (null), odometer (int ≥0),
  liters (>0, ≤200), total (>0, ≤1000), full_tank (bool, default true), station (≤60, null), created_at, updated_at.
- `car_expenses`: id, user_id, car_id (FK cascade), expense_date, category (lista acima), amount (>0, ≤100000),
  odometer (null), notes (≤200, null), created_at, updated_at.
- `list_items` ganha `due_date date null`, `due_time time null` (hora só com data).
- RLS "próprio" em tudo; refuels/expenses com WITH CHECK que exige o carro ser do próprio (como list_items).
- Bucket `car-photos`: privado, 5 MB, só `image/jpeg`; políticas em `storage.objects` que exigem
  `bucket_id = 'car-photos'` e primeira pasta = `auth.uid()`.

### Foto

- Ao escolher: redimensionada no browser (lado maior 1600 px, JPEG 0,85, orientação EXIF respeitada).
- Guardada localmente em IndexedDB (por id do carro) e, com conta e sessão de envio armada, enviada para
  o Storage; só depois de o envio correr bem é que `photo_version` vai para a fila (assim outro
  dispositivo nunca procura um ficheiro que ainda não existe). Sem rede/sem conta: fica marcada como
  pendente e é enviada no próximo login/ligação.
- Noutro dispositivo: se `photo_version` do carro ≠ versão da cópia local, descarrega e guarda.
- `photo_settings`: `{ focusX, focusY }` (0–100, enquadramento) e `{ blur: { on, x, y, size } }`
  (zona da matrícula em % da imagem). A desfocagem é aplicada só na visualização (canvas), o original fica intacto.
- Terminar sessão apaga as fotos locais (como o resto dos dados).

### Cálculos

- Consumo: abastecimentos ordenados por km; entre dois "depósito cheio" consecutivos, litros de todos
  os abastecimentos depois do primeiro até ao segundo (inclusive) ÷ km × 100. Média = soma dos litros
  dos segmentos ÷ soma dos km. Segmentos com km ≤ 0 ignorados.
- Custo por km (combustível) = soma do total € dos segmentos ÷ soma dos km.
- Km atuais = maior km entre abastecimentos, despesas com km e `initial_km`.
- Inspeção (ligeiros de passageiros): 4 anos após a matrícula, depois de 2 em 2 até aos 8, depois todos
  os anos; prazo = aniversário da matrícula. Um prazo conta como feito se a última inspeção for ≥ 3 meses
  antes dele. Próxima = primeiro prazo não feito (pode estar em atraso).
- IUC: pago no mês do aniversário da matrícula; o mês conta como pago se houver uma despesa IUC nesse mês.
- Seguro: próximo aniversário da data de renovação ≥ hoje.
- Óleo: `last_oil_km + oil_interval_km` vs. km atuais.

### Interface

- Nova vista `carView` e botão "🚗 Carro" na barra de navegação.
- Topo: foto (fundo cover com o enquadramento) com gradiente, nome "Marca Modelo" e "ano · combustível · cor",
  botões "Trocar carro" e "Mudar foto". Sem foto: ilustração simples e botão "Adicionar foto".
- Sem carros: cartão "Adiciona o teu carro".
- Janelas: carro (criar/editar/apagar), trocar carro, foto (escolher, enquadrar, desfocar matrícula,
  remover), abastecimento, despesa, viagem.
- Calendário: chips com estado guardado só no dispositivo; clicar num item de lista no calendário
  marca/desmarca (toast com "Anular"); clicar num abastecimento/despesa abre a janela de edição;
  clicar num prazo abre o separador Carro.

## O que fica para o construtor

Detalhes visuais seguindo `styles.css` (variáveis existentes, tema claro/escuro), textos de erro, e a
forma exata das janelas, desde que siga os padrões das janelas da Agenda (foco preso, Escape fecha).
