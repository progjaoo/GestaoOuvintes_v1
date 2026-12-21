# Equipe Preview - Plano 031

Esta branch nao pode ser promovida para Production: possui configuracao exclusiva de homologacao e noindex global.

- Uma API: Conta 88, painel, pedidos musicais e promocoes usam a mesma API e banco. Clerk Development autentica ouvintes; credenciais administrativas permanecem separadas.
- Banco exclusivo: projeto lucky-king-59752997, branch br-young-sound-bdeytcgo, database radio88_team_preview. A branch foi criada com schema somente; outro database vazio recebeu 43 migrations. Nenhum ouvinte ou senha foi copiado.
- Backup inicial e configuracoes privadas ficam fora do Git em /private/tmp/radio88-plan031. Transferir segredos para o cofre da equipe antes de encerrar a homologacao; nunca anexar esses arquivos a PR.
- Designer otiagolac@gmail.com: convite nominal com consultas selecionadas, sem acesso root, CPF completo, exportacoes ou gravacoes.
- Nao reutilizar hooks de producao. Publicacao do Feed permanece bloqueada ate criar hook da Preview.

## Workers finitos

Nao executar src/scripts/listener-email-worker.ts na Vercel: contem loop permanente de cinco segundos.

O runner `api-ouvintes/scripts/team-preview-worker.mjs` aceita `email` ou `retention`, faz uma unica chamada com timeout e nao repete automaticamente. Le CRON_SECRET e TEAM_PREVIEW_API_URL no servidor. A protecao Vercel pode exigir VERCEL_AUTOMATION_BYPASS_SECRET, nunca VITE.

- Email: POST /api/cron/listener-email, no maximo um job por chamada, payload cifrado, trava de concorrencia e chave idempotente do Resend. Somente destinatarios da equipe nesta Preview. Clerk gere o login novo; nao duplicar com cadastro legado.
- Retencao: GET /api/cron/music-request-retention, prazo 90 dias. Configurar Vercel Schedule diario somente para Preview apos verificar disponibilidade, autenticacao e alvo.
- Calendar: desligado. Nenhum cron oficial nem sincronizacao 24h.
- `vercel.json` nao possui crons nesta branch. Legacy Cron nao roda em Preview. Nao afirmar automacao ativa ate registrar a configuracao e prova de execucao do Schedule/evento.
- Nao consultar fila vazia a cada minuto. Convites administrativos ja utilizam envio finito durante a solicitacao; retries da outbox devem ser acionados por evento duravel ou manualmente ate habilitar a infraestrutura.

## Atualizacoes

Build/teste nos worktrees isolados, revisao do diff, push apenas na branch Preview, API primeiro e painel/site depois. Nenhum merge em main. Registrar URL imutavel, alias, commit e resultado da verificacao no progress.md.
