-- 0151 — Empresas › Dados: campo Segmento (texto livre com sugestões na tela).
-- Mostrado em CRM › Pós-venda › Carteira (coluna Segmento, ligada pela empresa com o mesmo CNPJ/CPF ou nome).
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS segmento text;
