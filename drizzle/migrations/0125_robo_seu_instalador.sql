-- 0125 — Robô no canal do Seu Instalador sem precisar habilitar conversa por conversa.
-- Chave própria (separada da Online). Mesmo expediente do robô; só o modo conversa (agendamento),
-- sem automações nem consultas da Online. Desligada por padrão.
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS robo_seu_instalador_ativo boolean NOT NULL DEFAULT false;
