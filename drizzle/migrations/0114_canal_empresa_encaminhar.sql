-- Central de Agendamento: um segundo WhatsApp (ex.: Seu Instalador) entra como canal do Gestão.
-- empresa: rótulo mostrado nas conversas ("Seu Instalador").
-- setor_padrao: setor em que as conversas novas desse canal entram (ex.: Agendamento); vazio = Atendimento.
-- encaminhar_webhook_url: cópia de cada aviso da Z-API para outro sistema (ex.: o do Seu Instalador no
--   Lovable), para ele continuar funcionando enquanto o Gestão recebe as mensagens.
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS empresa text;
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS setor_padrao text;
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS encaminhar_webhook_url text;
