-- Revisão de materiais › Salas (28/12/2026): salas como projetos. Cada sala tem nome e descrição (contexto e
-- orientações que todas as IAs seguem), uma memória de pendências própria e várias conversas paralelas.
-- Revisões de arte também podem ficar numa sala e seguem a descrição dela.

CREATE TABLE IF NOT EXISTS public.revisao_salas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  descricao text NOT NULL DEFAULT '' CHECK (length(descricao) <= 8000),
  arquivada boolean NOT NULL DEFAULT false,
  created_by uuid,
  autor_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.revisao_salas_conversas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sala_id uuid NOT NULL REFERENCES public.revisao_salas(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  manus_task_id text,
  created_by uuid,
  autor_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS revisao_salas_conversas_sala_idx ON public.revisao_salas_conversas (sala_id, updated_at DESC);

ALTER TABLE public.revisao_materiais ADD COLUMN IF NOT EXISTS sala_id uuid REFERENCES public.revisao_salas(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS revisao_materiais_sala_idx ON public.revisao_materiais (sala_id);

-- Mensagens: de uma revisão OU de uma conversa de sala.
ALTER TABLE public.revisao_materiais_mensagens ALTER COLUMN revisao_id DROP NOT NULL;
ALTER TABLE public.revisao_materiais_mensagens ADD COLUMN IF NOT EXISTS conversa_id uuid REFERENCES public.revisao_salas_conversas(id) ON DELETE CASCADE;
ALTER TABLE public.revisao_materiais_mensagens DROP CONSTRAINT IF EXISTS revisao_materiais_mensagens_dono;
ALTER TABLE public.revisao_materiais_mensagens ADD CONSTRAINT revisao_materiais_mensagens_dono CHECK ((revisao_id IS NULL) <> (conversa_id IS NULL));
CREATE INDEX IF NOT EXISTS revisao_materiais_mensagens_conversa_idx ON public.revisao_materiais_mensagens (conversa_id, created_at);
GRANT INSERT (conversa_id) ON public.revisao_materiais_mensagens TO authenticated;

-- Pendências: de uma revisão OU da sala (memória da sala, vale para todas as conversas dela).
ALTER TABLE public.revisao_materiais_pendencias ALTER COLUMN revisao_id DROP NOT NULL;
ALTER TABLE public.revisao_materiais_pendencias ADD COLUMN IF NOT EXISTS sala_id uuid REFERENCES public.revisao_salas(id) ON DELETE CASCADE;
ALTER TABLE public.revisao_materiais_pendencias DROP CONSTRAINT IF EXISTS revisao_materiais_pendencias_dono;
ALTER TABLE public.revisao_materiais_pendencias ADD CONSTRAINT revisao_materiais_pendencias_dono CHECK ((revisao_id IS NULL) <> (sala_id IS NULL));
CREATE INDEX IF NOT EXISTS revisao_materiais_pendencias_sala_idx ON public.revisao_materiais_pendencias (sala_id, created_at);
GRANT INSERT (sala_id) ON public.revisao_materiais_pendencias TO authenticated;

-- Quem criou vem do login; updated_at acompanha a edição.
CREATE OR REPLACE FUNCTION public.revisao_salas_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.created_by := auth.uid();
      SELECT p.name INTO NEW.autor_nome FROM public.profiles p WHERE p.user_id = auth.uid() LIMIT 1;
    END IF;
    NEW.created_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.revisao_salas_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_revisao_salas_autor ON public.revisao_salas;
CREATE TRIGGER trg_revisao_salas_autor BEFORE INSERT OR UPDATE ON public.revisao_salas FOR EACH ROW EXECUTE FUNCTION public.revisao_salas_autor();
DROP TRIGGER IF EXISTS trg_revisao_salas_conversas_autor ON public.revisao_salas_conversas;
CREATE TRIGGER trg_revisao_salas_conversas_autor BEFORE INSERT OR UPDATE ON public.revisao_salas_conversas FOR EACH ROW EXECUTE FUNCTION public.revisao_salas_autor();

-- Nova mensagem numa conversa sobe a conversa na lista.
CREATE OR REPLACE FUNCTION public.revisao_salas_conversa_mexeu()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.conversa_id IS NOT NULL THEN
    UPDATE public.revisao_salas_conversas SET updated_at = now() WHERE id = NEW.conversa_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.revisao_salas_conversa_mexeu() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_revisao_salas_conversa_mexeu ON public.revisao_materiais_mensagens;
CREATE TRIGGER trg_revisao_salas_conversa_mexeu AFTER INSERT ON public.revisao_materiais_mensagens FOR EACH ROW EXECUTE FUNCTION public.revisao_salas_conversa_mexeu();

ALTER TABLE public.revisao_salas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_salas_ler ON public.revisao_salas;
CREATE POLICY revisao_salas_ler ON public.revisao_salas FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_salas_criar ON public.revisao_salas;
CREATE POLICY revisao_salas_criar ON public.revisao_salas FOR INSERT TO authenticated WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_salas_editar ON public.revisao_salas;
CREATE POLICY revisao_salas_editar ON public.revisao_salas FOR UPDATE TO authenticated
  USING (public.menu_liberado('revisao-materiais') AND public.revisao_materiais_pode_excluir(created_by))
  WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_salas_excluir ON public.revisao_salas;
CREATE POLICY revisao_salas_excluir ON public.revisao_salas FOR DELETE TO authenticated
  USING (public.menu_liberado('revisao-materiais') AND public.revisao_materiais_pode_excluir(created_by));
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_salas;
CREATE POLICY "Only active staff" ON public.revisao_salas AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_salas FROM anon, authenticated;
GRANT SELECT, DELETE ON public.revisao_salas TO authenticated;
GRANT INSERT (nome, descricao) ON public.revisao_salas TO authenticated;
GRANT UPDATE (nome, descricao, arquivada) ON public.revisao_salas TO authenticated;
GRANT ALL ON public.revisao_salas TO service_role;

ALTER TABLE public.revisao_salas_conversas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_salas_conversas_ler ON public.revisao_salas_conversas;
CREATE POLICY revisao_salas_conversas_ler ON public.revisao_salas_conversas FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_salas_conversas_criar ON public.revisao_salas_conversas;
CREATE POLICY revisao_salas_conversas_criar ON public.revisao_salas_conversas FOR INSERT TO authenticated WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_salas_conversas_editar ON public.revisao_salas_conversas;
CREATE POLICY revisao_salas_conversas_editar ON public.revisao_salas_conversas FOR UPDATE TO authenticated
  USING (public.menu_liberado('revisao-materiais')) WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_salas_conversas_excluir ON public.revisao_salas_conversas;
CREATE POLICY revisao_salas_conversas_excluir ON public.revisao_salas_conversas FOR DELETE TO authenticated
  USING (public.menu_liberado('revisao-materiais') AND public.revisao_materiais_pode_excluir(created_by));
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_salas_conversas;
CREATE POLICY "Only active staff" ON public.revisao_salas_conversas AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_salas_conversas FROM anon, authenticated;
GRANT SELECT, DELETE ON public.revisao_salas_conversas TO authenticated;
GRANT INSERT (sala_id, titulo) ON public.revisao_salas_conversas TO authenticated;
GRANT UPDATE (titulo) ON public.revisao_salas_conversas TO authenticated;
GRANT ALL ON public.revisao_salas_conversas TO service_role;
