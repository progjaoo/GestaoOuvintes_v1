# Recuperacao da sincronizacao Calendar em Production

Data: 03/12/2026. Diagnostico documental; nenhuma sincronizacao/reconexao foi iniciada.

## Evidencia observavel

- BrowserOS na UI autenticada de Production mostrou fonte ativa `88 - ENQUETE`, programa padrao Bom Dia 88, permissao Calendar somente leitura, conexao registrada em 19/11/2026 11:14 e ultima sincronizacao concluida em 26/11/2026 11:10.
- Em 03/12, a projecao do Gestao ainda listava `MUSICA DE JUBILO` em 01/12 e `SUZANE` em 02/12, sem evento em 03/12. Isso nao corresponde ao print da agenda oficial enviado pelo titular.
- O intervalo de sete dias e compativel com expiracao de refresh token quando o consentimento OAuth externo esta em Testing, mas nao confirma a causa.

## Nao confirmado nesta tarefa

- SHA/deployment atual de API, painel e institucional; root directory efetivo no Vercel.
- Logs e resultado HTTP do Cron entre 26/11 e 03/12, estado do segredo CRON sem revelar seu valor, disponibilidade/duracao do Cron e execucao por source.
- Estado Testing/Production do OAuth consent screen, token refresh real, `invalid_grant` ou erro Calendar atual.
- Calendar event IDs correspondentes aos titulos dos prints. A comparacao por nome/data sem IDs nao e prova de movimento versus substituicao.

## Proximo diagnostico autorizado

1. Operador com acesso ao projeto API em Vercel confere deployment SHA/root directory, Cron executions e logs sanitizados.
2. Conferir somente presenca/escopo/config, jamais copiar valores dos segredos para o relatorio.
3. Se logs confirmarem `CALENDAR_RECONNECT_REQUIRED`, pedir ao titular que reautorize a conta no fluxo existente, apos confirmar o app OAuth e redirect URI. Nao usar token de teste nem conceder escopos adicionais.
4. Uma sincronizacao autenticada pode criar/alterar enquetes no banco. Executar apenas apos revisar outcome esperado e informar o titular; nao escrever na agenda Google.

## Baseline de codigo

Os arquivos de servico Calendar, materializador, cron e telas-alvo nao tinham alteracoes locais no inicio desta execucao. O worktree contem outras alteracoes preexistentes; devem permanecer intocadas. Testes unitarios Calendar/parser/schema/cron: 5 arquivos, 67 testes aprovados; `npm run typecheck` aprovado em 03/12/2026. Isso nao valida credencial nem deployment de Production.

## Implementacao local em 03/12/2026

- Adicionada migration aditiva 0040 para separar tentativa, ultima leitura completa, aplicacao editorial, estado e codigo de erro sanitizado.
- Sync distingue `completed`, `partial`, `failed` e `resync_required`; resposta 410 preserva eventos e o timestamp da ultima leitura, removendo apenas o cursor incremental para leitura completa futura.
- Calendario projeta datas, titulo, horario e programa do evento de origem; janela da enquete aparece em campos separados. Filtro de programa usa o programa mapeado no evento, nao o programa de uma enquete possivelmente divergente.
- Reconciliacao atualiza somente enquete futura agendada, sem respostas, edicao manual, conflito ou retirada; preserva o mesmo ID/slug e envia alteracoes protegidas a revisao.
- Gestao separa `Atualizar visualizacao` (GET local) de `Sincronizar Google` (POST autorizado), informa saude/resultado e invalida consultas relacionadas.
- Institucional remove o CTA assim que `endsAt` vence, mesmo se o refetch falhar, e revalida ao retornar ao Safari/aba.
- Validacao: suite descartavel `scripts/test-calendar-staging.sh` passou; duas execucoes de migrations; 5 arquivos/77 testes da suite Calendar integrada e unitarias; typecheck e build da API. Gestao: 2 arquivos/10 testes e build. Institucional: 1 arquivo/2 testes, `tsc -b` e build client. `git diff --check` passou.

## Ainda pendente

- A causa operacional de Production continua sem confirmacao: deployment SHA/root, logs Cron, presenca/configuracao efetiva dos env vars sem valores, estado do OAuth e erro de refresh ainda exigem consulta autorizada no Vercel/Google Cloud.
- Nao foi executado sync real, reautorizacao, publicacao de enquetes, migracao em Preview/Production ou deploy. Nenhuma escrita/exclusao no Google Calendar.
- Containers 3012/5181/8086 nao foram reconstruidos: este checkout tem mudancas preexistentes extensas, e o contexto Compose ativo nao foi confirmado nesta etapa. A suite usa apenas Postgres efemero isolado.
- Nao houve BrowserOS end-to-end da nova build local, Preview, tres ciclos de Cron, nem validacao posterior a sete dias de autorizacao. Estes continuam gates antes de declarar recuperacao operacional completa.

## Conferencia e branch Preview em 03/12/2026

- BrowserOS/Vercel confirmou Production API Ready no SHA cd8f52a9ade2006df9142624e4735e0bbb055e0c. A main remota permanece nesse SHA.
- Cron ativo a cada cinco minutos. Logs observados entre 14:55 e 15:20 UTC em 03/12 retornam CALENDAR_RECONNECT_REQUIRED em cada ciclo; causa imediata confirmada e renovacao OAuth recusada, nao ausencia de executor. Expiracao por Testing ainda nao comprovada.
- O clientId publico configurado no Calendar nao corresponde aos clientes do projeto institucional inicialmente aberto. Nao alterar esse projeto nem criar credencial substituta sem confirmar o projeto de origem do cliente.
- Titular limitou expressamente a entrega a branch e Preview, aguardando conferencia antes de continuar. Sem merge/main, migracao Production, reautorizacao ou sync real.
- Recorte produzido da base de Production, sem alteracoes dos planos 016-019 e sem Institucional: branch codex/plan023-calendar-reliability, commit 237b43720e3e29ebce0844fabd4a867bb28defb4, 18 arquivos. Worktrees originais intactos.
- Preview API BBaqCSFgGuErJu9CzCByug6hwQpp e painel B35qzCxyrjiv7NzZa1MxLBAevSfZ ficaram Ready; painel abriu login no BrowserOS. URLs: https://gestaoouvintes88fm-2s3muez55-mosaicolabs-4518s-projects.vercel.app/ e https://gestaoouvintes88fm-g43hwxmij-mosaicolabs-4518s-projects.vercel.app/.
- Recorte sem sorteios validado novamente: Postgres efemero com migrations 0001-0030 existentes e apenas 0040 nova, runner duas vezes, 77 testes Calendar/typecheck/build; 22 testes novos de dominio; 10 testes e build painel.
- Preview publicada nao equivale a homologacao funcional: variaveis Calendar estao restritas a branch anterior e o painel possui URL de API Preview anterior. Confirmar vinculo backend/banco e escopos da nova branch, aplicar 0040 somente em banco isolado confirmado e fazer login de homologacao. O banco Preview antigo documentado br-rapid-unit-bdlk9tcs/radio88_preview foi inspecionado somente leitura e esta em 0016; nao aplicar 0040 diretamente nele sem migracoes predecessoras e confirmacao do destino.
