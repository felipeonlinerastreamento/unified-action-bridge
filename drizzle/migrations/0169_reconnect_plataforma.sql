-- Reconnect: plataforma de rastreamento de onde veio o status de cada placa (YUV, Systemsat, Movias...).
-- Gravada na importação (pelo nome do arquivo ou escolhida na tela de importação) e mostrada ao lado da
-- placa na confirmação do envio em massa. Vazia nas importações anteriores a esta mudança.
ALTER TABLE public.rc_vehicles ADD COLUMN IF NOT EXISTS platform text;
