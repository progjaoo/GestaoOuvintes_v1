# Plano016 B1/B2 - entrega em staging

## Escopo e gates

- Opt-in explicito por campanha, inicialmente apenas em rascunho e sem participacoes/cadastros legados.
- LISTENER_PROMOTIONS_ENABLED e false por padrao; true exige contas habilitadas. Nenhum arquivo de ambiente foi alterado.
- B1: painel Campanhas > Regulamento; API GET/PUT /api/admin/campaigns/:id/promotion-rules, permissoes campaign.read/update. expectedVersion evita sobrescrita concorrente. Cada versao tem autor/data/texto imutavel.
- B2: GET /api/public/listener-account/promotions/:slug e POST .../:slug/entries. Body estrito {ruleVersion,accepted:true}; nao aceita profileId. Web reutiliza cookie/Origin/CSRF e fachada confiavel; native usa Bearer opaco, source expo.
- Institucional: /promocoes/:slug, texto do regulamento sem HTML, aceite explicito e recibo/numero. Login e cadastro continuam em /minha-conta. Retorno ao regulamento apos login e manual. O modal legado oferece link ao novo fluxo quando recebe AUTHENTICATED_PROMOTION_REQUIRED.
- Identidade/perfil vem exclusivamente da conta verificada; sem merge, sem vincular dispositivo e sem modificar enquetes.
- Account -> session -> profile -> campaign e a ordem de locks. Consulta final revalida sessao/conta/documento/perfil/janela apos espera; campaign serializa regras, numeracao e inscricoes. Constraints asseguram perfil/campanha, recibo e numero unicos.
- Reenvio com sessao valida, mesma versao e campanha ainda aberta retorna mesmo recibo. Nao ha nova inscricao nem novo aceite. Campanha fechada/sessao revogada continua rejeitada.
- Regra congela na primeira inscricao. Nao ha mecanica de alteracao posterior: rejeita novas versoes e mudancas do periodo/links/descricao pelo editor generico; pausa/encerramento continuam possiveis. Trigger fornece defesa adicional.
- Instagram/curtir/compartilhar sao declaracoes no texto, com conferencia MANUAL pelo marketing do contemplado. Nao ha verificacao automatica nem comprovacao de titularidade de CPF.
- Migration 0033 aditiva, sem atualizar campanhas existentes. Guards de listener_registration e campaign_participation fecham bypass e corrida com opt-in; o guard da participacao e deferred para exigir recibo atomico.

## Verificacao executada

- Migration 0001..0033 aplicada somente em plan016_promotions_test, PostgreSQL descartavel autorizado em 127.0.0.1:55479.
- Integracao B1/B2: 9/9 aprovados na rodada 09:14:34. Inclui HTTP Origin/CSRF/body estrito/web/native, concorrencia 8 chamadas com recibo unico, versoes, congelamento, guards reais nas DUAS tabelas, sessao/perfil invalidos, janela apos lock e reset REAL concorrente com inscricao. Sem envio de e-mail.
- Depois dessa rodada foram adicionadas assercoes HTTP nos tres endpoints legados e resposta 409 explicita no editor generico de campanha. A reexecucao foi bloqueada por ECONNREFUSED no banco descartavel. Essas ultimas verificacoes de integracao estao PENDENTES, embora os guards e a rejeicao pelo service ja tenham passado na rodada anterior.
- API unitarios: 282/282, 33 arquivos (gates de contas/promocoes desligados nessa regressao). Typecheck API aprovado.
- Painel: 183/183, 30 arquivos. Typecheck e Vite build aprovados.
- Institucional: 263/263, 55 arquivos. Typecheck e Vite build aprovados.
- Servidor institucional: 34/34, incluindo allowlist, traversal, metodos, Origin/CSRF forwarding e destino fixo sem SSRF.
- Warnings existentes: React Router future flags/act, Browserslist desatualizado e chunk >500kB. Nao foram tratados nesta fatia.

## Reexecucao seletiva

Na copia de api-ouvintes: sh scripts/test-plan016-promotions.sh
Runner aponta EXCLUSIVAMENTE para plan016_promotions_test e usa configuracao sintetica. Nenhum teste desse runner chama o provedor de e-mail. --unit executa regressao unitaria sem acesso ao banco, com gates desligados. configLoader runner evita gravar bundles temporarios dentro do node_modules compartilhado.

## Limites

Nao executados: smoke visual em navegador, cliente nativo em aparelho, build SSR/prerender/SEO completo, Docker, deploy, banco de trabalho ou Production. Nenhuma promocao real foi criada/publicada/ativada. Apuracao, suplentes, conferencias/entrega, listagem de minhas inscricoes e retorno automatico apos login ficam fora desta fatia. A campanha/regulamento real precisa da validacao responsavel antes de qualquer habilitacao; codigo nao certifica conformidade juridica.

## Validacao final pelo responsavel - 23/11/2026

A pendencia de integracao descrita acima foi resolvida: novo PostgreSQL descartavel radio88-plan016-b-final-test, runner executado apos todas as alteracoes, 9/9 testes aprovados e typecheck aprovado. Os 25 arquivos do manifest foram aplicados seletivamente. Migration 0033 e imagens atualizadas no Docker de trabalho; API /health OK, painel/institucional saudaveis, worker saudavel. Build Docker completo do institucional concluido. BrowserOS autenticado abriu Campanhas > Regulamento sem salvar/alterar campanhas. Nenhuma promocao real criada/publicada; gate LISTENER_PROMOTIONS_ENABLED permanece false. Ainda nao homologados: inscricao real completa em navegador e aplicativo nativo em aparelho.
