# Plano 016 - Homologacao de identidade e diretorio de ouvintes

Atualizacao: 23/11/2026. Escopo: primeira fatia, sem rollout de Production e sem reformular campanhas/banners/modais. Plano completo: [Plano 016](../plans-ecossistema/plan-016-promocoes-ouvintes-apuracao-premios.md).

## Onde conferir

- Painel Docker: http://127.0.0.1:5181/ouvintes/perfis (requer login administrativo e listener.read global).
- Cadastros legados: http://127.0.0.1:5181/ouvintes/cadastros (preservado).
- Formulario no institucional: http://127.0.0.1:8086/minha-conta. Contas habilitadas no Docker local em 23/11, com Resend e worker ativos. Verificacao de e-mail continua obrigatoria; Production nao foi alterada.
- API local: http://127.0.0.1:3012, tabelas novas em migration 0031. Backup local anterior em /tmp/radio88-before-plan016.dump (privado, nao versionar).

## Configuracao local e futura, sem valores secretos

API: LISTENER_ACCOUNTS_ENABLED=true; LISTENER_APP_BASE_URL=origem HTTPS do institucional (HTTP loopback em local); LISTENER_CPF_ENCRYPTION_KEY e LISTENER_CPF_HMAC_KEY, duas chaves distintas de 32 bytes em hexadecimal; LISTENER_WEB_PROXY_SECRET de pelo menos 32 caracteres. Resend usa RESEND_API_KEY e RESEND_FROM_EMAIL; o guard existente de e-mail administrativo tambem exige ADMIN_APP_BASE_URL quando essas variaveis sao definidas.

Servidor institucional: LISTENER_ACCOUNT_API_URL aponta para a origem da API; LISTENER_WEB_PROXY_SECRET deve coincidir com a API, nunca VITE/EXPO_PUBLIC. Browser chama /api/listener-account, sem credenciais entre dominios. Em Vercel, a fachada usa x-vercel-forwarded-for; no Docker direto, o endereco do socket. Nao adotar qualquer X-Forwarded-For externo sem configurar/verificar a cadeia de proxies. Referencia: https://vercel.com/docs/headers/request-headers.

E-mail: chamar POST /api/cron/listener-email com Bearer CRON_SECRET por executor autenticado, ou executar node dist/src/scripts/listener-email-worker.js em processo Docker separado. Cada execucao processa um item; medir fila e capacidade antes de definir intervalo. Nao usar setInterval em funcao serverless, nem trabalho apos responder. Links por fragmento, expiram em 30 minutos, confirmacao requer a senha escolhida. Conta pendente expira em 24 horas; nova tentativa invalida o link anterior.

No painel, VITE_LISTENER_ACCOUNTS_ENABLED=true mostra o diretorio apos a API habilita-lo. LISTENER_DIRECTORY_ENABLED=true permite diretorio mesmo com criacao de contas desativada. Ambos exigem a migracao instalada.

## Contrato para o app futuro

Origem backend /api/public/listener-account. X-Listener-Client:native; origem declarada expo_ios/expo_android no cadastro. POST signup/login/request-verification/verify-email/forgot-password/reset-password/logout; GET session; PATCH profile. Login nativo retorna accessToken opaco e expiresAt. Enviar Authorization: Bearer; nao enviar cookies, Origin de browser ou tokens administrativos. Sessao expira em 12 horas; aplicativo futuro precisa tratar 401 e reautenticar. Nenhum refresh token foi inventado para esta fatia.

CPF/e-mail nao sao editaveis via PATCH profile. Perfil: nome/bairro/cidade/telefone; documento somente mascarado na resposta. Cliente nao decide listener ID, status verificado, papel, grants ou identificador de outra pessoa. Navegacao/streaming/enquetes nao exigem esse login.

## Gates antes de liberar cadastro real

1. Verificar Resend e entrega real em conta autorizada, callback institucional correto e tracking de links desativado para verificacao/reset.
2. Confirmar dispatcher e alertas de fila; nenhum erro silencioso deve ser tratado como e-mail entregue.
3. Provar HTTPS, flags de cookie, IP por visitante, Origin/CSRF e ausencia de segredos nos logs no ambiente alvo.
4. Aprovar politica de retencao, privacidade e atendimento a conflitos de CPF. Validacao matematica nao confirma documento; nao fazer merge por telefone.
5. Revalidar regras de campanhas antes de ligar conta e sorteio; preservar acesso livre ao site/app e enquetes.
6. Homologar jornada no app real iOS/Android quando o cliente nativo for implementado. Contrato testado nao equivale a release das lojas.

## Reversao

Desativar flags e voltar as imagens before-plan016 se necessario, mantendo tabelas/dados. Nao executar DROP nem restaurar backup por cima de novos registros sem reconciliacao. Nao remover volumes. Backup contem dados locais e deve permanecer protegido e ter retencao operacional definida.

## A4 validada em 23/11/2026

Dois e-mails de verificacao/recuperacao autorizados e confirmados delivered no Resend; jornada completa em banco descartavel, com revogacao da sessao antiga e limpeza de payload. Delivered significa entrega ao servidor do destinatario, nao leitura. Dominio verificado com open/click tracking desativados. Chave existente reutilizada em arquivo privado ignorado pelo Git, modo 0600.

Worker local inclui healthcheck para fila parada (mais de cinco minutos) e falha terminal recente; logs somente agregados. Docker unhealthy precisa ser acompanhado pelo operador; nao ha alerta remoto configurado nesta entrega. Monitoramento hospedado e HTTPS/cookies seguros precisam de homologacao propria antes do rollout.

Para subir a API/worker local com o compose existente, definir LISTENER_ACCOUNTS_ENABLED=true e LISTENER_LOCAL_API_ENV_FILE para o arquivo privado .env.listener-accounts.local do checkout Gestao; usar --profile listener-email e iniciar somente api e listener-email-worker. Sem essa variavel explicita a API continua desabilitada por padrao seguro. Nunca versionar o arquivo privado ou passar chave em argumento de comando.

A5 tambem validada: historico administrativo aceita page/pageSize, padrao 1/20, maximo 50, retorna participationsPagination; indice migration 0032. Conjunto estatico de 121 participacoes testado em banco descartavel. Consulta viva por offset nao equivale a snapshot de apuracao.
