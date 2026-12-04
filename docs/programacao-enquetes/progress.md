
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
