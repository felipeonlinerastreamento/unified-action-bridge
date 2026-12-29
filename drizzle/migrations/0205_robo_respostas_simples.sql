-- Respostas simples do robô nas conversas em que ele não está habilitado (só Online, 28/12).
-- Lista de assuntos ligados em Configurações › Robô; vazia = desligado, que é como ela nasce.
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS robo_simples_assuntos text[] NOT NULL DEFAULT '{}';
