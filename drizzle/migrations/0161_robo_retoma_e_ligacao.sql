-- Robô de atendimento (modo conversa): entra sozinho quando o cliente fica horas sem resposta da equipe,
-- volta quando o operador entrou e saiu sem responder, e puxa a conversa depois de uma ligação recusada.
-- Padrão de 30 minutos sem resposta da equipe (escolha do Felipe, 18/12); vazio = desligado (Configurações › Robô).
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS robo_auto_ligar_minutos integer DEFAULT 30,
  ADD COLUMN IF NOT EXISTS robo_volta_operador_minutos integer DEFAULT 30,
  ADD COLUMN IF NOT EXISTS robo_atende_ligacao boolean NOT NULL DEFAULT true;
