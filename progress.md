
## Plano 031 - Preview equipe (2026-12-21)

API integrada em https://radio88-equipe-api.vercel.app, health ok no BrowserOS; painel Ready em https://radio88-equipe-painel.vercel.app, protegido pela Vercel e ainda sem homologacao autenticada. Neon exclusivo br-young-sound-bdeytcgo/radio88_team_preview, 43 migrations; seed 11 programas/37 horarios idempotente. Dev/Designer provisionados inativos, sem senhas copiadas, convites pendentes. Workers finitos testados manualmente (email processed=0; retencao deletedCount=0, 90 dias), sem scheduler ativo. API: 20 testes direcionados aprovados. Painel: build passou; 409 testes passaram e 42 falharam. Institucional build local completo passou com avisos SSR; deploy aguarda conta Vercel proprietaria e Feed Preview. Nenhum merge em main ou publicacao produtiva. Registro detalhado em ECOSSISTEMA - PORTAL/progress.md e docs/preview/team-preview-runbook.md.

Gate adicional: R2 Preview respondeu 401 em HEAD somente leitura de programacao/config/Feed. Programacao publica da API Preview permanece 503, apesar do health 200. Nenhuma escrita R2 realizada. Corrigir chave restrita Preview antes da entrega ao Designer; nao usar producao como fallback.
