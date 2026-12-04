# Plano 023 - recorte de Preview

## Retomada em 04/12/2026

O alias estavel confirmado no Vercel para esta branch e:
`https://gestaoouvintes88fm-api-git-co-61db99-mosaicolabs-4518s-projects.vercel.app`.
O alias 04a862 pertence a Preview anterior. Nao apontar a Preview para Production.

### Configuracao assistida pendente

- Escopo exclusivo: Preview / `codex/plan023-calendar-reliability`.
- API: `GOOGLE_CALENDAR_ENABLED=true`, client ID/secret do cliente autorizado,
  `GOOGLE_CALENDAR_ALLOWED_ID` da agenda 88 - ENQUETE e chave de cifra exclusiva
  do banco Preview. Nao copiar token nem chave de cifra de Production.
- `GOOGLE_CALENDAR_REDIRECT_URI` deve ser o alias 61db99 acima seguido de
  `/api/admin/calendar-integrations/oauth/callback`; cadastrar a mesma URL
  no cliente OAuth Google antes de autorizar.
- Manter `GOOGLE_CALENDAR_CRON_ENABLED=false`, timer local e publicacoes
  desabilitados durante homologacao. Habilitar automacao somente apos conferir
  resultados e isolamento do banco.
- Painel: `VITE_CADASTROS_API_URL` deve apontar para o alias 61db99;
  CORS da API deve permitir o alias exato do painel Preview:
  `https://gestaoouvintes88fm-git-codex-bbbea1-mosaicolabs-4518s-projects.vercel.app`.
- Conferir as migrations do banco isolado antes de qualquer execucao; a
  preparacao anterior registra 0030 e 0040 aplicadas na branch
  `plan023-calendar-preview-20261203`, mas isso nao substitui nova verificacao.
- Redeploy API/painel; confirmar rota Calendar registrada, login, novo
  connectedAt apos consentimento e sincronizacao controlada sem duplicacao.

As variaveis nao foram salvas nesta retomada: a automacao bloqueou alvos
ambiguos na UI para prevenir acesso acidental a segredos. Nao contornar.

Data: 03/12/2026. Base: cd8f52a9ade2006df9142624e4735e0bbb055e0c.

## Escopo

Somente Calendar API/painel: saude persistida, resultado parcial/410, projecao fonte/enquete separada, reconciliacao futura protegida e controles distintos de leitura local/sync. Inclui apenas a migration aditiva 0040, sem migrations dos Planos 016-019. Institucional e demais evolucoes ficam fora.

## Evidencia operacional

BrowserOS confirmou API Production Ready no commit base acima e Cron ativo a cada cinco minutos. Logs de 03/12 entre 14:55 e 15:20 UTC mostram CALENDAR_RECONNECT_REQUIRED em todas as tentativas. Portanto o Cron executa, mas a credencial atual precisa de reautorizacao. Nao atribuir automaticamente a Testing sem conferir o projeto OAuth correspondente ao clientId configurado; o projeto institucional inicialmente consultado nao contem esse cliente.

## Verificacao do recorte

- Postgres Docker efemero em rede interna: migrations 0001-0030 existentes e 0040, runner duas vezes, suite Calendar 5 arquivos/77 testes; typecheck e build API.
- Novos testes unitarios health/outcome/reconciliacao: 3 arquivos/22 testes.
- Painel Calendar: 2 arquivos/10 testes e build.
- Nenhuma dependencia dos planos de sorteios/Commercial nova foi copiada.

## Gates

Titular autorizou somente branch e Preview. Nao fazer merge, migracao Production, reautorizacao ou sync real sem continuar apos conferência.
A Preview deve usar banco isolado; nenhuma variavel/token de Production deve ser copiado. Credenciais Preview existentes estao restritas a outra branch no Vercel e devem ser verificadas antes de homologacao funcional.
Migration nao roda no build nem no startup. Aplicar 0040 somente no banco Preview confirmado, com backup/aceite apropriado. Nao chamar deploy Ready de integracao funcional.
Rollback de codigo preserva coluna/migration e todos os votos/eventos. Nenhuma escrita/exclusao Calendar e permitida.

## Acesso Preview - 03/12/2026

Titular autorizou as mesmas contas administrativas de Production na Preview. Criada branch Neon isolada plan023-calendar-preview-20261203 (br-holy-wildflower-bdyxu6n9), a partir da Preview anterior, sem copiar banco de Production. Migrations 0030/0040 aplicadas apenas nessa copia. Tres identidades ativas sincronizadas somente por leitura da origem: hashes de senha preservados e conferidos, sem sessoes ou tokens de Production. Segredos JWT/IP proprios da nova branch. Flags de publicacao e automacao desativadas para evitar efeitos externos durante conferencia de acesso.

## Acesso administrativo da Preview (2026-12-03)

- Banco isolado na branch Neon `plan023-calendar-preview-20261203`, derivada de outra Preview; nao aponta para producao.
- Somente as tres identidades administrativas ativas e hashes de senha foram sincronizados, sem sessoes ou tokens de producao. Senhas de producao nao foram alteradas.
- JWT e segredo de hash IP sao exclusivos da Preview. Calendar/Cron e publicacoes permanecem desabilitados nesta branch.
- Erro de inicializacao identificado nos logs: configuracao parcial do Resend herdada. Trio de variaveis configurado somente para `codex/plan023-calendar-reliability`, usando remetente autorizado e URL desta Preview. Nenhum email foi disparado nesta verificacao.
- Validacao de runtime e login ainda pendente apos o redeploy.

### Runtime verificado

API deploy `GGhS9M6aUeFecs2p8XusU5iaFWDL` Ready; health HTTP 200. Formulario no BrowserOS alcancou esta API (preflight 204, credenciais invalidas para usuario inexistente). Autenticacao real depende de o responsavel informar a senha atual diretamente no navegador. Calendar/Cron permanecem desabilitados; nao confundir esta verificacao de acesso com homologacao OAuth.

### Login real confirmado

O responsavel entrou com sua senha de producao diretamente no BrowserOS. Sessao autenticada observada em `/enquetes/calendario`. Integracao Calendar ainda desabilitada nesta branch: calendario retorna `Rota nao encontrada`; sincronizacao real pendente de habilitacao e autorizacao isoladas. Producao permanece inalterada.
