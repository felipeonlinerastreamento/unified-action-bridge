-- Teste de instalação pelo robô: só roda nas conversas em que alguém da equipe ligar (chave por conversa,
-- desligada por padrão). Ligar/desligar pelo botão "Teste de instalação" no topo da conversa da Central.
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS teste_instalacao_ativo boolean NOT NULL DEFAULT false;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS teste_instalacao_por uuid;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS teste_instalacao_em timestamptz;
