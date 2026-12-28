-- Aviso de roubo sem resposta também para quem acompanha todo roubo, 24 horas (pedido do Felipe em 24/12),
-- mesmo com responsável ou setor na conversa. Os avisos da equipe não mudam. Lista vazia = desligado.
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS roubo_avisar_user_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE public.bot_auto_reply_settings
   SET roubo_avisar_user_ids = ARRAY(SELECT id FROM auth.users WHERE lower(email) = 'felipe@onlinerastreamento.com.br')
 WHERE roubo_avisar_user_ids = '{}';
