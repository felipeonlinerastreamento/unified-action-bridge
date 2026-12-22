-- Observação livre do contrato (Contratos › Detalhe e ao mover para a aba Fornecedores).
ALTER TABLE public.contratos ADD COLUMN IF NOT EXISTS observacao text;
