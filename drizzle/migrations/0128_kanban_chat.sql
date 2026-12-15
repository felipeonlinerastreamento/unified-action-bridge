-- Kanban também no menu Chat: cada quadro tem as suas colunas (agendamento | chat) e cada conversa guarda a
-- coluna de cada quadro separada, então mexer num quadro não tira a conversa do lugar no outro.
ALTER TABLE public.agendamento_kanban_colunas ADD COLUMN IF NOT EXISTS quadro text NOT NULL DEFAULT 'agendamento';
ALTER TABLE public.agendamento_kanban_colunas DROP CONSTRAINT IF EXISTS agendamento_kanban_colunas_quadro_check;
ALTER TABLE public.agendamento_kanban_colunas ADD CONSTRAINT agendamento_kanban_colunas_quadro_check CHECK (quadro IN ('agendamento', 'chat'));

INSERT INTO public.agendamento_kanban_colunas (nome, cor, ordem, quadro)
SELECT v.nome, v.cor, v.ordem, 'chat' FROM (VALUES
  ('Novas', 'slate', 1), ('Em atendimento', 'blue', 2), ('Aguardando cliente', 'amber', 3), ('Resolvendo', 'violet', 4)
) AS v(nome, cor, ordem)
WHERE NOT EXISTS (SELECT 1 FROM public.agendamento_kanban_colunas WHERE quadro = 'chat');

ALTER TABLE public.zapi_chats
  ADD COLUMN IF NOT EXISTS kanban_chat_coluna_id uuid REFERENCES public.agendamento_kanban_colunas(id) ON DELETE SET NULL;
