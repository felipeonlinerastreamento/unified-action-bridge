-- Configurador: última resposta da consulta de saldo da SMSMarket (sem credenciais), para conferir o formato.
ALTER TABLE public.cfg_sms_config
  ADD COLUMN IF NOT EXISTS saldo_resposta jsonb,
  ADD COLUMN IF NOT EXISTS saldo_resposta_em timestamptz;
