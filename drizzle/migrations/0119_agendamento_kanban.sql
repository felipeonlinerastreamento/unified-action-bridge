-- Central de Agendamento: Kanban com colunas editáveis. Cada conversa fica numa coluna (zapi_chats.kanban_coluna_id);
-- sem coluna, aparece na primeira.
CREATE TABLE IF NOT EXISTS public.agendamento_kanban_colunas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 60),
  cor text NOT NULL DEFAULT 'slate',
  ordem int NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.agendamento_kanban_colunas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "agendamento_kanban_colunas_staff" ON public.agendamento_kanban_colunas;
CREATE POLICY "agendamento_kanban_colunas_staff" ON public.agendamento_kanban_colunas FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agendamento_kanban_colunas TO authenticated;
GRANT ALL ON public.agendamento_kanban_colunas TO service_role;

INSERT INTO public.agendamento_kanban_colunas (nome, cor, ordem)
SELECT v.nome, v.cor, v.ordem FROM (VALUES
  ('Novas', 'slate', 1), ('Em atendimento', 'blue', 2), ('Aguardando cliente', 'amber', 3), ('Agendado', 'emerald', 4)
) AS v(nome, cor, ordem)
WHERE NOT EXISTS (SELECT 1 FROM public.agendamento_kanban_colunas);

ALTER TABLE public.zapi_chats
  ADD COLUMN IF NOT EXISTS kanban_coluna_id uuid REFERENCES public.agendamento_kanban_colunas(id) ON DELETE SET NULL;
