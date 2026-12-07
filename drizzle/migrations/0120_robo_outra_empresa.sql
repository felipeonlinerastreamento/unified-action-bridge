-- Robô de agendamento também nas conversas do Seu Instalador (canal com `empresa`): a ficha guarda de qual empresa veio.
ALTER TABLE public.bot_agendamentos ADD COLUMN IF NOT EXISTS empresa text;
