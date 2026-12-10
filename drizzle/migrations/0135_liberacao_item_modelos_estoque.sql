-- 0135 — Vínculo do item de Liberação de Equipamento com os modelos da Disponibilidade Física.
-- Com modelos vinculados, a disponibilidade mostrada na solicitação (menu Ações) conta exatamente
-- esses modelos; sem vínculo, continua pela semelhança de nome (src/lib/laboratorio-itens.ts).
ALTER TABLE public.liberacao_equipamento_items
  ADD COLUMN IF NOT EXISTS modelos_estoque text[] NOT NULL DEFAULT '{}';
