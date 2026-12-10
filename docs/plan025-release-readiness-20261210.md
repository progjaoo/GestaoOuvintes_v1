# Plano 025 — candidato de liberação

## Verificações de 10/12/2026

- Painel: 447/447 testes aprovados, zero erros não tratados; lint e build aprovados.
- API: 388 testes aprovados e 202 testes de integração opt-in ignorados; build aprovado. Configuração sintética, sem acesso ao banco produtivo nessa rodada.
- Corrigido conflito de foco em Select dentro de Dialog: os quatro componentes Radix foram alinhados para compartilhar react-focus-scope 1.3.4 e react-dismissable-layer 1.2.4. Não desabilitar o foco modal.
- Testes atualizados para abas oficiais, Selects acessíveis e listas desktop/mobile. Mantidas as verificações de RBAC, privacidade, negação autoritativa, versões e proibição de apuração arquivada.
- O stub scrollIntoView é exclusivo do jsdom; não altera o navegador de produção.
- O checkout tem node_modules próprio; as dependências do checkout compartilhado do Docker não foram modificadas.

## Contratos de Produção

As exceções PLAN025_PREVIEW_DATABASE_URL e de e-mail só se aplicam a VERCEL_ENV=preview com a branch exata codex/plan025-vercel-preview-20261210. Em Production, DATABASE_URL, Resend, Google Calendar e demais integrações continuam usando as variáveis produtivas existentes. Não promover variáveis/tokens da Preview para Production e não rotacionar a chave de cifra Google, JWT ou credenciais R2.

Migrations 0031–0039 e 0041 já foram aplicadas e conferidas em Produção nesta execução após ensaio isolado. Conferir o ledger antes de qualquer tentativa adicional. A conta Super Admin indicada possui as 17 permissões novas individuais; não houve grant para todos os administradores.

## Configuração necessária antes de concluir rollout

No projeto API gestaoouvintes88fm-api, confirmar SWEEPSTAKES_ENABLED=true e acrescentar LISTENER_DIRECTORY_ENABLED=true, LISTENER_PROMOTION_DRAWS_ENABLED=true, LISTENER_PROMOTION_AWARDS_ENABLED=true. No painel, VITE_LISTENER_ACCOUNTS_ENABLED=true exibe o diretório de Ouvintes. Essas flags não habilitam contas públicas e não executam apuração, publicação ou entrega automaticamente. LISTENER_ACCOUNTS_ENABLED e LISTENER_PROMOTIONS_ENABLED não devem ser ativados sem as respectivas dependências.

A revisão automática da ferramenta ainda bloqueou a abertura de Add Environment Variable, antes de permitir preencher esse payload. O merge não transfere variáveis de Preview; a ausência dessas flags deixaria funcionalidades desabilitadas. Não contornar o bloqueio com outra ferramenta nem alterar defaults de código para ativar os mesmos recursos.

## Gate restante

Alinhar as flags autorizadas pela revisão; acompanhar builds de Preview deste commit; conferir visualmente pelo BrowserOS; integrar na main e acompanhar ambos os deployments. Depois, conferir login existente, programas, enquetes, Google conectado/fresh, Sorteios, Cadastros e leitura de mídia R2. Nenhuma apuração/publicação real é necessária para esse smoke. Build pronta não equivale a deploy concluído.
