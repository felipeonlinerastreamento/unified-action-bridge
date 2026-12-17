-- Configurador: situação da conexão com a SMSMarket (último teste e último aviso recebido pelo webhook).
ALTER TABLE public.cfg_sms_config
  ADD COLUMN IF NOT EXISTS conexao_ok_em timestamptz,
  ADD COLUMN IF NOT EXISTS conexao_erro text,
  ADD COLUMN IF NOT EXISTS conexao_erro_em timestamptz,
  ADD COLUMN IF NOT EXISTS webhook_recebido_em timestamptz;
