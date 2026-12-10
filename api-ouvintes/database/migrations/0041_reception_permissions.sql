INSERT INTO permission(key,description) VALUES
 ('promotion.operations.read','Consultar inscritos e operacoes de sorteios autorizadas'),
 ('poll.handoff.read','Preparar a consulta de participacoes de enquetes para encaminhamento manual')
ON CONFLICT(key) DO NOTHING;
-- No role or user receives these permissions automatically.
