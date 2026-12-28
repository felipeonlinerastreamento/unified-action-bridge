-- Revisão de materiais (28/12/2026):
-- 1. Sala "Geral": conversas de dúvidas de qualquer pessoa, só com o contexto geral da empresa. Fica na aba
--    Contexto geral, fora da lista de salas. Uma só (índice único parcial).
-- 2. Menção @sala numa conversa chama o especialista de outra sala: a descrição e a memória dela vão junto no
--    pedido daquela mensagem (feito no servidor; nada a mudar no banco além do registro das menções).
ALTER TABLE public.revisao_salas ADD COLUMN IF NOT EXISTS geral boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS revisao_salas_uma_geral ON public.revisao_salas (geral) WHERE geral;
INSERT INTO public.revisao_salas (nome, descricao, geral)
SELECT 'Geral', 'Conversa geral da empresa: qualquer pessoa da equipe tira dúvidas aqui. As IAs respondem com base no contexto geral; quando o assunto for de um setor, indicam a sala (ex.: @gestao-financeira).', true
WHERE NOT EXISTS (SELECT 1 FROM public.revisao_salas WHERE geral);

ALTER TABLE public.revisao_materiais_mensagens ADD COLUMN IF NOT EXISTS salas_mencionadas text[];
