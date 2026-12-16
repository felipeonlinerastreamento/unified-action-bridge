-- 0154 — RH: técnicos do Seu Instalador (pedido do Felipe, 16/12/2026).
-- Cada técnico do cadastro do Seu Instalador (API /technicians) ganha ficha no RH, ligada pelo id
-- do técnico. Gravado só pelo servidor (rhImportarTecnicosSi, depois de rh_allowed()).
ALTER TABLE public.rh_colaboradores ADD COLUMN IF NOT EXISTS si_tecnico_id text;
CREATE UNIQUE INDEX IF NOT EXISTS rh_colaboradores_si_tecnico_uidx
  ON public.rh_colaboradores (si_tecnico_id) WHERE si_tecnico_id IS NOT NULL;
