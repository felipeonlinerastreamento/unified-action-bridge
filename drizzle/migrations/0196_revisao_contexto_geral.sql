-- Revisão de materiais › Contexto geral (28/12/2026): um texto único com o contexto da empresa que todas as salas
-- recebem antes da descrição da própria sala. Mesma linha de configuração das regras da marca; só gestor edita.
ALTER TABLE public.revisao_materiais_config ADD COLUMN IF NOT EXISTS contexto_geral text NOT NULL DEFAULT '';
ALTER TABLE public.revisao_materiais_config DROP CONSTRAINT IF EXISTS revisao_materiais_config_contexto_tam;
ALTER TABLE public.revisao_materiais_config ADD CONSTRAINT revisao_materiais_config_contexto_tam CHECK (char_length(contexto_geral) <= 20000);
GRANT UPDATE (contexto_geral) ON public.revisao_materiais_config TO authenticated;
