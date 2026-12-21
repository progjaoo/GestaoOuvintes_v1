
## 19/11/2026 - Retirada manual do ar

- Enquetes > Gestao > Acoes > Retirar do ar, com poll.close, confirmacao e preservacao de votos, mensagens e cadastros. Link direto e novas submissoes bloqueados no backend.
- Automacao continua para proximas enquetes, mas respeita closed/canceled/archived mesmo apos edicao externa. Nenhuma escrita/exclusao no Google. Retirada definitiva por enquete, nao pausa global reversivel.
- Repasse das participacoes aos locutores, operacao completa dos cadastros, selecao e sorteios permanecem pendentes de especificacao/implementacao. Nao anunciar esses fluxos como prontos.
- CTA da home atualiza no refetch de 15s, mais cache de ate 5s; backend bloqueia submissoes ao encerrar.

## 19/11/2026 - Cor da borda da capa no card No Ar (local)

- Diagnosticado mapa de arquivos Preview no Institucional sem metadado equivalente na API de Production. Correcao na branch codex/program-image-edge-color-local: migracao 0030, extracao Sharp no upload, cor por asset e campo opcional imageEdgeColor no snapshot.
- Backfill idempotente com dry-run e auditoria; sete capas locais atualizadas, repeticao zero. Sem regravar R2 ou alterar enquetes/usuarios. Backup PostgreSQL local preservado.
- Typecheck/build API e 272 testes unitarios aprovados. Imagem Docker reproduzivel preparada; atualizacao local aplicada, sem deploy/migracao em Production.
- Procedimento e limites: program-image-colors.md. Publicacao da grade pelo painel local ainda exige sessao administrativa valida.

### Conferencia da cor publicada no institucional local

- Titular realizou login no BrowserOS e a grade foi publicada pelo fluxo autorizado: revisao 53 no namespace preview/radio-88. API publica retornou 11 programas e 37 horarios; seis capas ativas incluem imageEdgeColor.
- Home Docker conferida com Temperatura Gospel: borda #FFB900, fundo derivado, capa carregada e altura 370px. Logo da radio preservada no mini player. Bom Dia 88 consta com #E73C24. Nenhuma enquete ou participacao foi alterada; endpoints locais de enquete ativa desses programas retornaram poll:null.
- Publicacao/conferencia local concluida, sem deploy ou migracao em Production.

## 19/11/2026 - Rollout autorizado das cores em Production

- Titular autorizou publicar os ajustes finais. Backup Neon backup-before-program-image-colors-20261119 (br-winter-flower-axotspub), sem compute adicional.
- Migracao 0030 aplicada em main pelo runner db:migrate. Backfill operacional leu apenas as seis capas publicas vinculadas a Production, com a mesma extracao Sharp validada localmente, limite de tamanho e sem regravar R2. Seis metadados atualizados em transacao e auditados; nenhum ID/arquivo de Preview copiado.
- Typecheck/build API e 272 testes unitarios aprovados. API e publicacao do snapshot de Production pendentes de conferencia apos deploy. Enquetes e dados de ouvintes nao foram modificados pelo backfill.

### Fechamento da publicacao das cores

- API commit 1b8c6d5 em Production READY (9559w9vQEaTTByFDsEo1wP1241zm). Titular confirmou explicitamente a publicacao e a grade oficial foi publicada pela interface autenticada na revisao 10, namespace production/radio-88: 11 programas, 37 horarios e seis capas com imageEdgeColor.
- Institucional oficial conferido com Temperatura Gospel: borda #FFB900, fundo derivado e altura 370px. Mini player preserva a logo colorida da radio. Nenhuma enquete foi reaberta, nenhuma resposta/cadastro foi criado e nenhuma escrita/exclusao foi feita no Google Agenda.
- Backup Neon br-winter-flower-axotspub preservado; credencial temporaria de banco removida apos migracao/backfill. Retorno a API anterior exige preservar o parser compativel com imageEdgeColor ou republicar previamente um snapshot no formato antigo; nao remover a coluna/migracao para reverter a interface.

## 03/12/2026 - Correcao de reconexao OAuth do Google Calendar (Plano 023)

- Diagnostico em Production: API e cron ativos; cron registrava `CALENDAR_RECONNECT_REQUIRED`. O painel iniciava OAuth (POST 200), mas fechava o popup ao observar `connected: true` de uma conexao antiga, sem aguardar o callback da nova autorizacao.
- Correcao isolada na branch `codex/plan023-calendar-reliability`: o popup so e considerado concluido quando `connectedAt` muda em relacao ao valor observado antes do fluxo OAuth. O escopo permanece somente leitura e nenhuma escrita/exclusao e feita no Google Calendar.
- Teste de regressao comprova que a conexao antiga nao encerra o popup e que uma nova conexao encerra; teste direcionado (4 testes) e build do painel aprovados. Suíte completa, lint e validacao visual da Preview pendentes antes de promover a correcao.
- Nenhuma reconexao ou sincronizacao real foi considerada concluida nesta etapa. Depois de validar a Preview, publicar somente a correcao do painel autorizada e repetir OAuth + sincronizacao controlada em Production.

## 04/12/2026 - Retomada isolada e bloqueios de homologacao Calendar

- Branch remota recuperada em checkout isolado a partir de e453ae8; worktrees com evolucoes dos planos 016-019 preservados.
- BrowserOS confirmou o alias estavel da API desta branch: `gestaoouvintes88fm-api-git-co-61db99-mosaicolabs-4518s-projects.vercel.app`. A validacao de callback aceitava apenas o alias Preview anterior; adicionada permissao exata para o novo, sem wildcard e sem alterar Production.
- O 404 Calendar na Preview e coerente com o desligamento deliberado registrado na preparacao de acesso. Nao representa falha de senha nem deve ser resolvido apontando para Production.
- Reforcado o polling OAuth contra resposta tardia apos cancelamento/desmontagem e contra falso cancelamento quando o callback conclui e fecha a janela. Baseline connectedAt e limite de cinco minutos preservados.
- Pendente: configurar o conjunto Calendar apenas na branch Preview; preservar banco isolado e publicacoes/Cron desligados. Registrar o callback novo no mesmo cliente Google autorizado. Nenhum token de Production deve ser copiado.
- A automacao bloqueou cliques ambiguos na pagina de variaveis; nenhuma variavel foi salva. Login da Preview solicitado ao titular no BrowserOS. Nao houve OAuth real, sync, migration ou deploy Production nesta retomada.
- Verificacao desta retomada: painel 28 arquivos/174 testes, lint e build aprovados; API 6 arquivos/103 testes de Calendar, typecheck e build aprovados. Aviso preexistente de chunk acima de 500 kB no painel; nao bloqueia compilacao. Integracao Google real ainda nao homologada.

## 04/12/2026 - OAuth Calendar isolado na Preview com a conta Mosaico

- Criado o projeto Google Cloud `radio-88-fm-enquetes-516712` na conta `mosaicolabs@gmail.com`; Calendar API habilitada e consentimento External/Testing. Na primeira tentativa, a tabela de test users estava vazia; apos o Google negar o consentimento, `mosaicolabs@gmail.com` foi adicionado e confirmado na audiencia do projeto.
- Cadastrado o escopo minimo `calendar.events.readonly` e criado um cliente Web OAuth de Preview com callback HTTPS exato do alias estavel da API. Uma credencial temporaria criada durante a configuracao foi excluida antes de uso; a credencial substituta foi salva sem ser registrada neste repositorio.
- Variaveis do Calendar configuradas somente para Preview/branch `codex/plan023-calendar-reliability`: client ID/secret novos, ID permitido da agenda `88 - ENQUETE`, callback e chave de cifra isolada. `GOOGLE_CALENDAR_CRON_ENABLED=false`; Production nao foi alterada.
- Apos verificacao de identidade na Vercel, o deployment Preview `GvexpMnaEQ8WxCrMycCYasvstB3V` ficou READY. O endpoint protegido `/api/admin/calendar-integrations/status` respondeu 401 sem sessao tanto no deployment quanto no alias estavel, confirmando que a rota foi registrada e o processo nao encerrou por credenciais ausentes.
- A agenda oficial `88 - ENQUETE` foi compartilhada pelo proprietario `producao88fm@gmail.com` com `mosaicolabs@gmail.com` usando somente `Ver detalhes dos eventos`. A permissao foi conferida nas configuracoes; o convite chegou ao Gmail Mosaico e a conta exibiu eventos reais de novembro/dezembro. Nenhum evento foi editado ou excluido.
- No painel Preview autenticado, a fonte apresentada e `88 - ENQUETE`, com `Bom Dia 88` como programa padrao. A primeira tentativa de OAuth foi negada porque a lista de test users estava vazia. Apos incluir a conta Mosaico, o consentimento concluiu; o callback confirmou `connected: true`, `readOnly: true` e apenas `calendar.events.readonly`.
- A sincronizacao manual no Preview foi concluida. A tela confirmou estado `fresh` e ultimo sucesso em 04/12/2026, 10:33; tres registros foram atualizados: duas perguntas estruturadas, `ENFEITES DE NATAL: CRISTAO PODE DECORAR A CASA?` e `CASAMENTO POR AMOR OU POR INTERESSE?`, aguardam conferencia no Gestao, e um evento sem dados completos continua pendente de ajuste. Nenhuma enquete foi publicada pelo teste.
- `GOOGLE_CALENDAR_CRON_ENABLED` permanece `false` na Preview: a validacao comprova OAuth e sync manual somente nesse ambiente, nao a execucao automatica agendada. Naquele momento, nao houve escrita/exclusao no Google Agenda, deploy nem alteracao de variaveis em Production. Nenhum segredo ou token foi gravado no repositorio.

## 04/12/2026 - Preparacao de Production

- A branch `codex/plan023-calendar-reliability` passou na suite completa da API (323 testes aprovados, 101 ignorados por dependerem de servicos/ambientes externos), nos 111 testes unitarios focados em Calendar, typecheck e build. O painel passou em 174 testes; a Preview autenticada concluiu sync manual real.
- No Neon Production (`gestao-ouvintes-prod`, branch `main`), foi criado o snapshot manual `before-plan023-calendar-production-2026-12-04` (`snap-twilight-mouse-axc33c2y`). Confirmado que `0040_calendar_sync_health.sql` nao estava aplicada; migration aditiva executada em transacao e registro conferido em `schema_migration`. Nenhuma linha de enquete/evento foi alterada.
- O projeto Vercel de Production ja possui variaveis Calendar, `GOOGLE_CALENDAR_ENABLED=true` e callback no dominio padrao `gestaoouvintes88fm-api.vercel.app`; a URL de dominio propria ainda nao foi configurada. Nenhum segredo ou token foi revelado, substituido ou copiado da Preview.
- Criado no Google Cloud da conta Mosaico o projeto separado `radio-88-fm-enquetes-producao` e habilitada a Calendar API. O assistente de consentimento externo esta no passo final, aguardando que o titular revise e aceite a Google API Services User Data Policy. Nenhum cliente OAuth de Production, segredo, token ou nova autorizacao foi criado ainda.
- Nao foi adicionado dominio personalizado ao Vercel nem alterada a rota de Production: a tentativa de salvar `api.radio88fm.com` foi bloqueada pelo controle de risco e requer confirmacao explicita do dominio e do DNS. O dominio atual no Vercel permanece somente `gestaoouvintes88fm-api.vercel.app`.
- O commit de documentacao foi enviado para a branch remota, mas a criacao do PR no GitHub falhou: a sessao BrowserOS `mosaicolabs` nao e colaboradora do repositorio. Nao houve PR, merge ou deploy; nao foi usado outro usuario/metodo para contornar o controle de acesso.
- A sincronizacao automatica/reconexao definitiva de Production continua pendente: concluir consentimento e branding do OAuth de Production, criar cliente e callback compativeis, configurar as credenciais somente em Production, reconectar a conta Mosaico e comprovar leitura real; observar a execucao inicial do Cron antes de declarar a automacao concluida.


## 03/12/2026 - Plano 023: confiabilidade Calendar (implementacao local)

- Migration 0040 e contratos de saude/outcome adicionam timestamps separados para tentativa, leitura completa e aplicacao editorial, codigos allowlisted e estados partial/failed/resync_required. HTTP 410 nao adianta last-success, nao apaga staging e sinaliza leitura integral necessaria.
- Calendario separa metadados do evento Google da janela da enquete, inclusive dia inteiro e programa mapeado na origem. Filtro usa o programa do evento, nao metadado de enquete vinculada potencialmente obsoleto.
- Reconciliacao conserva ID/slug em mudanca segura de enquete futura, agendada, sem resposta/edicao local, e valida conflito de edicao. Retiradas/terminais e itens protegidos nao sao reabertos nem sobrescritos.
- Gestao separa consulta local de sync Google autorizada e expõe estados/reconexao/resultado; Institucional expira o CTA pelo endsAt mesmo em erro de rede e revalida ao voltar ao foco.
- Validacao em Postgres Docker descartavel: duas migrations consecutivas e suite Calendar 5 arquivos/77 testes; typecheck/build API aprovados. Gestao 10 testes dirigidos e build; Institucional 2 testes dirigidos, TypeScript e build client; diff check aprovado.
- Nao executados: sync real/reautorizacao, mutacao Google, migracao/deploy Preview ou Production, BrowserOS na nova build dos containers, tres ciclos de Cron ou observacao apos sete dias. Root cause de Production continua dependendo de logs Vercel/Google e deployment SHA. Containers operacionais preservados por contexto Compose ainda nao confirmado; nao houve commit/staging.

### 03/12/2026 - Diagnostico confirmado e Preview exclusiva

- BrowserOS confirmou API Production cd8f52a e Cron a cada cinco minutos com CALENDAR_RECONNECT_REQUIRED em ciclos consecutivos: reautorizacao e necessaria; Testing nao foi comprovado. Nenhum comando de sync/reatorizacao foi executado.
- A pedido do titular, somente branch/Preview: codex/plan023-calendar-reliability, commit 237b437, construidos a partir da base de Production em repositorio temporario; 18 arquivos de Calendar e documentacao, sem planos de sorteios, Institutional ou mudancas preexistentes. Main/containers/bancos operacionais preservados.
- API e painel Vercel Preview Ready. Painel https://gestaoouvintes88fm-g43hwxmij-mosaicolabs-4518s-projects.vercel.app/ abre login. Ainda nao homologado: falta vincular a nova API e env Calendar/banco da nova branch; nenhuma migration remota aplicada. Detalhes no runbook calendar-production-recovery.md.
- Recorte isolado passou suite descartavel 77 testes/migrations duas vezes/build API, 22 testes de dominio e 10 testes/build painel. Titular ira conferir antes de autorizar continuidade; sem merge ou publicacao Production.

## 07/12/2026 - Plano 024: Recepcao e encaminhamento manual de enquetes

- Decomposicao em seis tarefas testaveis concluida antes da implementacao, conforme autorizacao e decisoes confirmadas pelo responsavel. Execucao planejada em Luna EXTRA ALTO; nao foram criados subagentes nesta rodada.
- Migration aditiva 0041 registra somente `promotion.operations.read` e `poll.handoff.read`; nao concede grants. Leitura operacional por nova permissao se limita a sorteios, sem abrir campanhas gerais ou base de ouvintes. O trio legado continua compativel.
- API adiciona consultas paginadas de inscritos e operacoes de sorteios, e consulta/preparacao auditada de participacoes por `radio_poll_submission.id`. Voto e mensagem so aparecem pelos respectivos FKs explicitos; escopo de programa exige host ativo; sessoes, DENY e grants globais sao revalidados.
- A projecao nao infere registros legados nem inclui dados de contato/notas; campos de texto que contiverem e-mail, telefone ou CPF sao redigidos tambem no servidor. Auditoria guarda enquete e quantidade, sem texto, nomes ou IDs selecionados.
- Painel adiciona rota Recepcao por permissao, consulta paginada de inscricoes, filtros restritos a sorteios e reuso das telas autorizadas de conferencia/entrega. No modo Recepcao, esconde gestao, apuracao, alocacao, contato e substituicao, mesmo se a conta tiver grants extras.
- Enquetes permitem ate dez submissões, selecao por ID, previa em memoria com validade de dez minutos e copia manual. Troca de enquete/usuario, erro, expiracao e copia limpam selecao e previa; nao ha persistencia local nem chamada de envio.
- API: 50 arquivos/359 testes passaram na suite geral (21 arquivos de integracao ignorados sem env de banco); integracao T024 em PostgreSQL descartavel aplicou migrations 0001-0041 duas vezes e passou 25/25; integracao existente de premios/entrega/idempotencia 12/12; etapa 6, 47 arquivos/349 testes. Typecheck/build aprovados. Painel: 42 arquivos/406 testes e build aprovados.
- BrowserOS abriu nova aba, sem copiar `sessionStorage`: a porta Docker 5181 responde com bundle antigo e rota ausente; a fonte local em Vite redireciona `/recepcao` para `/login` sem sessao. Testes cobrem rota e fluxo autenticados, mas essa tela nao foi conferida visualmente com conta autenticada.
- Nenhuma permissao/conta foi provisionada, nenhum grant foi escrito. Migration aplicada somente em bancos descartaveis; bancos e containers Docker persistentes, volumes, Preview, producao, WhatsApp, push e merge ficaram inalterados. Build painel ainda avisa que o chunk principal excede 500 kB.

### 08/12/2026 - Rollout local do Plano 024 (concluído)

- Backup integral pré-migration de `radio88_feed_preview`: `/Users/joaomvalente/.codex/worktrees/institucional-production-security/institucional/local-dev/plan017-rollout/database-before-plan024-20261208.dump`, 744,556 bytes, modo 600. Não houve leitura do conteúdo do dump.
- API, painel e Institucional recompilados no Compose `radio88-feed`; migrations pendentes 0039, 0040 e 0041 aplicadas no startup. Worker e PostgreSQL preservados. Cinco containers healthy no último check.
- Permissões `promotion.operations.read` e `poll.handoff.read` constam no catálogo, sem grants individuais adicionados. Suite geral não foi repetida; build TypeScript e teste runtime de storage local 3/3 rodaram dentro de `radio88-feed-api-1`, incluindo o header CORP `cross-origin`.
- Storage local opt-in para capas usa somente `demo/sweepstakes`, validado pelo modo development, banco local Preview e host interno; a rota pública devolve WebP desse namespace. Nenhuma escrita externa em R2.
- Pela UI autenticada foram publicados: Kit da Rádio 88 (`1d462559-f473-476e-97be-674a9c91b30a`, `http://127.0.0.1:8086/sorteio-demo-local-kit-radio`, aberto); Experiência Musical 88 (`4d9ce9fb-6120-458b-a3cd-82e1138b0c3f`, `http://127.0.0.1:8086/sorteio-demo-local-experiencia-musical`, início 2027-02-01 / upcoming); Café com a 88 (`0bbf8723-04ab-4ba5-a969-d810162fb562`, `http://127.0.0.1:8086/sorteio-demo-local-cafe-com-a-88`, encerrado). BrowserOS confirmou os três cards, capas e estados.
- Smoke nos containers: catálogo e detalhe das três páginas 200; três imagens WebP 200 com CORP cross-origin; páginas Institucional 200; `sitemap-sorteios.xml` 200 com os três slugs. Consulta por IDs confirmou zero `promotion_entry` e zero `sweepstake_draw`. Kit está aberto e inscrições habilitadas somente na stack local em `127.0.0.1`; nenhuma inscrição fictícia foi criada.
- API, painel, Institucional, worker e PostgreSQL healthy. Migrations 0039–0041 aplicadas; nenhuma conta/senha/grant novo. Sem Preview, produção, push ou merge.

## 2026-12-21 - Janela operacional do Calendar / consumo Neon

- Branch isolada `codex/calendar-business-hours`, base `7b6e3f9` (deployment de producao conferido); nenhum arquivo dos outros worktrees foi alterado.
- Cron Vercel limitado a segunda a sexta, 09:15 a 12:30, inclusive, America/Sao_Paulo. Mantida frequencia de cinco minutos: 40 chamadas/dia, 200/semana, antes 2016/semana.
- Tres expressoes UTC (12:15-12:55, 13:00-14:55, 15:00-15:30), sem sobreposicao. Se a legislacao de fuso mudar, revisar as expressoes UTC; a protecao em runtime usa o fuso IANA.
- Automacao retorna `outside_window` antes de `pool.connect()` fora da janela, inclusive no timer local. Sincronizacao manual autorizada permanece disponivel.
- Separacao preservada: sincronizacao cria/atualiza enquetes agendadas; a consulta publica aceita `scheduled` e `published` e aplica `starts_at`/`ends_at`. A abertura nao depende de nova consulta ao Google no minuto de inicio. Mudancas no Google fora da janela serao percebidas na proxima janela ou por sincronizacao manual.
- Sem mudanca no Google Calendar, sem migracao SQL, sem troca de banco, sem alterar pausas manuais de enquetes.
- Incidente: Neon `gestao-ouvintes-prod` informou limite mensal 100 CU-horas atingido, uso 109,97 CU-horas e compute suspenso. Esta correcao reduz chamadas futuras; nao restaura a franquia esgotada nem garante sozinha todo o consumo mensal abaixo do limite. Publicacao de grade R2 ainda requer verificacao independente.
- Deploy nao executado nesta etapa; validacao de producao depende da publicacao desta branch e da liberacao do banco.
- Validacao local: 43 testes passaram (janela, cron semanal exaustivo, ausencia de conexao fora da janela, resultado de sincronizacao e regressao de enquetes publicas); typecheck e build passaram; `git diff --check` sem erros.

## 2026-12-21 - Preview do hotfix e auditoria de consumo

- Commit enviado: `f4fdac4758455ff3b13cd905048229aa470289f7`, branch `codex/calendar-business-hours`, exatamente seis arquivos de cron, protecao temporal, testes e progresso. Base remota `7b6e3f9` conferida com fetch. Nenhum outro plano integrado.
- Preview API `eDdUwf27bSkMNv3mwNCGWZnSVX4e`, URL https://gestaoouvintes88fm-50ozivs87-mosaicolabs-4518s-projects.vercel.app: build Ready (17 s), mas smoke `/health` retornou 500. Log confirma configuracao herdada: credenciais Calendar presentes com GOOGLE_CALENDAR_ENABLED=false. Nao e falha do novo cron.
- Publicacao bloqueada deliberadamente ate smoke de Preview passar. Revisao automatica impediu abrir a edicao de variaveis; nao houve bypass nem alteracao de variaveis. Necessario configurar somente a branch de Preview: manter Calendar/cron desabilitados e sobrescrever como vazias as quatro credenciais opcionais herdadas (CLIENT_ID, CLIENT_SECRET, REDIRECT_URI, TOKEN_ENCRYPTION_KEY), ou fornecer configuracao completa de homologacao aprovada. Nunca copiar credenciais de producao. Depois redeploy Preview e revalidar `/health`, autenticacao do cron e checks.

### Auditoria de economia (propostas, nao incluidas no codigo deste hotfix)

- Meta operacional sugerida: 70 CU-horas/mes, reserva de 30; alertas em 50/70/85, com projecao ate o fim do ciclo. Nao mirar 99/100: autoscaling e uso imprevisto podem suspender antes da equipe reagir. A franquia renova no ciclo mensal do provedor, nao em janela movel de 30 dias.
- Novo cron em 22 dias uteis: janela continua aproximada de 3h20/dia incluindo espera para suspensao, ~73h20 de compute ativo. A 0,25 CU seriam ~18,3 CU-horas; a 0,5 CU ~36,7; a 2 CU ~146,7. Sao cenarios, nao previsao de consumo: outras consultas e branches podem manter compute ativo fora da janela.
- Compute de producao observado 0,25 a 2 CU. Avaliar teto 0,5 CU apos teste de carga e latencia, sem reduzir capacidade as cegas. Limitar autoscaling nao libera franquia ja esgotada. Medir tambem branches de preview no mesmo projeto; preferir projeto isolado e desligar computes de teste ociosos com aprovacao, sem excluir dados.
- `src/routes/public-polls.ts`: GET tem CDN s-maxage=5 e chama `public-poll-service.ts`, que consulta enquete e, se houver resultado, grade/excecoes. Prioridade alta: snapshot publico em R2 para leituras de enquete e ausencia de enquete, preservando inicio/fim, retirada manual imediata e privacidade; votos/identidade seguem transacionais no PostgreSQL. Cache somente em memoria serverless nao garante descanso do banco.
- `src/config/env.ts`: PUBLIC_CONFIG_READ_MODE default database. Conferir o valor efetivo em producao; usar modo R2 apenas com publicacao validada e mecanismo de atualizacao funcionando. Campanhas/banners publicos nao devem consultar SQL em cada visitante. Nao alterado nesta entrega.
- `src/database/client.ts`: pool max default 10 por instancia, idle 30s e connection timeout 5s. Avaliar endpoint pooled e limite por instancia, com teste de concorrencia; o limite de conexoes nao e o mesmo que CU-horas e sua reducao isolada nao resolve cron frequente.
- Programacao ja usa R2; snapshot expira em 30 dias. Projetar renovacao/alerta antes do vencimento e leitura resiliente sem mascarar grade fora de vigencia. Tratar separadamente do limite Neon.
- Reduzir polling em abas ocultas e consultas de configuracao de formularios, agrupar carregamentos e verificar uptime checks que executem SQL. Polling do player/VOX nao implica uso de Neon por si so.
- Antes de prometer operacao gratuita: medir pelo menos 7 dias representativos e projetar para 31 dias, incluindo calendario, operacao administrativa, sessoes publicas, votos, sorteios e previews. Nenhuma garantia de disponibilidade permanente em plano gratuito.
