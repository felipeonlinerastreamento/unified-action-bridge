-- Robô de atendimento (modo conversa): entra sozinho quando o cliente fica horas sem resposta da equipe,
-- volta quando o operador entrou e saiu sem responder, e puxa a conversa depois de uma ligação recusada.
-- robo_auto_ligar_horas vazio = desligado (a gestão escolhe as horas em Configurações › Robô).
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS robo_auto_ligar_horas numeric,
  ADD COLUMN IF NOT EXISTS robo_volta_operador_minutos integer DEFAULT 60,
  ADD COLUMN IF NOT EXISTS robo_atende_ligacao boolean NOT NULL DEFAULT true;
