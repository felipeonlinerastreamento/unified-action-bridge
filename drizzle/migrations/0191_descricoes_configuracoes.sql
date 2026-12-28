-- Configurações: descrição de cada tela (botão "i" ao lado do título). Toda a equipe lê; só admin edita.
CREATE TABLE IF NOT EXISTS public.descricoes_telas (
  chave text PRIMARY KEY CHECK (char_length(chave) BETWEEN 1 AND 80),
  texto text NOT NULL DEFAULT '' CHECK (char_length(texto) <= 4000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.descricoes_telas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS descricoes_telas_ler ON public.descricoes_telas;
CREATE POLICY descricoes_telas_ler ON public.descricoes_telas FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS descricoes_telas_admin ON public.descricoes_telas;
CREATE POLICY descricoes_telas_admin ON public.descricoes_telas FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
GRANT SELECT, INSERT, UPDATE ON public.descricoes_telas TO authenticated;

-- Quem editou e quando vêm do login.
CREATE OR REPLACE FUNCTION public.descricoes_telas_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.descricoes_telas_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_descricoes_telas_autor ON public.descricoes_telas;
CREATE TRIGGER trg_descricoes_telas_autor BEFORE INSERT OR UPDATE ON public.descricoes_telas
  FOR EACH ROW EXECUTE FUNCTION public.descricoes_telas_autor();
