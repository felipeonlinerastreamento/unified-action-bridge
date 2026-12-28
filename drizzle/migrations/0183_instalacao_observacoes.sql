-- Catálogo: observações em cada arquivo (do Drive ou anexado), escritas no Gestão ou pelo técnico no app do Seu Instalador.
-- arquivo_id = id do arquivo no Drive ou de instalacao_anexos. Observação não se edita: cada um acrescenta a sua.
CREATE TABLE IF NOT EXISTS public.instalacao_observacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  catalogo_id uuid NOT NULL REFERENCES public.instalacao_catalogos(id) ON DELETE CASCADE,
  arquivo_id text NOT NULL CHECK (length(arquivo_id) BETWEEN 1 AND 200),
  arquivo_nome text,
  texto text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 2000),
  origem text NOT NULL DEFAULT 'gestao' CHECK (origem IN ('gestao','app')),
  autor_nome text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS instalacao_observacoes_catalogo_idx ON public.instalacao_observacoes (catalogo_id, created_at);

-- Quem escreve pelo Gestão: autor, nome e origem vêm do login, não da tela.
CREATE OR REPLACE FUNCTION public.instalacao_observacao_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
    NEW.origem := 'gestao';
    NEW.created_at := now();
    SELECT p.name INTO NEW.autor_nome FROM public.profiles p WHERE p.user_id = auth.uid() LIMIT 1;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.instalacao_observacao_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_instalacao_observacao_autor ON public.instalacao_observacoes;
CREATE TRIGGER trg_instalacao_observacao_autor BEFORE INSERT ON public.instalacao_observacoes
  FOR EACH ROW EXECUTE FUNCTION public.instalacao_observacao_autor();

ALTER TABLE public.instalacao_observacoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS instalacao_observacoes_ler ON public.instalacao_observacoes;
CREATE POLICY instalacao_observacoes_ler ON public.instalacao_observacoes FOR SELECT TO authenticated USING (public.menu_liberado('instalacao'));
DROP POLICY IF EXISTS instalacao_observacoes_criar ON public.instalacao_observacoes;
CREATE POLICY instalacao_observacoes_criar ON public.instalacao_observacoes FOR INSERT TO authenticated WITH CHECK (public.menu_liberado('instalacao'));
DROP POLICY IF EXISTS instalacao_observacoes_excluir ON public.instalacao_observacoes;
CREATE POLICY instalacao_observacoes_excluir ON public.instalacao_observacoes FOR DELETE TO authenticated USING (public.instalacao_pode_excluir(created_by));
DROP POLICY IF EXISTS "Only active staff" ON public.instalacao_observacoes;
CREATE POLICY "Only active staff" ON public.instalacao_observacoes AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.instalacao_observacoes FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.instalacao_observacoes TO authenticated;
GRANT ALL ON public.instalacao_observacoes TO service_role;
