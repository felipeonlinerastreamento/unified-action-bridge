-- Catálogo (ex-Instalação): catálogo enviado pelo app do técnico do Seu Instalador.
-- origem: gestao (cadastrado na tela), drive (pasta do Google Drive) ou app (enviado pelo técnico); enviado_por = nome do técnico.
ALTER TABLE public.instalacao_catalogos
  ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'gestao',
  ADD COLUMN IF NOT EXISTS enviado_por text;
DO $$ BEGIN
  ALTER TABLE public.instalacao_catalogos ADD CONSTRAINT instalacao_catalogos_origem_chk CHECK (origem IN ('gestao','drive','app'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- padrao: catálogo conferido como o padrão de instalação daquela máquina/equipamento (marcado no Gestão).
ALTER TABLE public.instalacao_catalogos
  ADD COLUMN IF NOT EXISTS padrao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS padrao_em timestamptz,
  ADD COLUMN IF NOT EXISTS padrao_por uuid;
-- Arquivo enviado pelo técnico entra no catálogo que já existe; enviado_por guarda quem mandou.
ALTER TABLE public.instalacao_anexos ADD COLUMN IF NOT EXISTS enviado_por text;
UPDATE public.instalacao_catalogos SET origem = 'drive' WHERE drive_id IS NOT NULL AND origem = 'gestao';
