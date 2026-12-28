-- Revisão de materiais › Conversa com as IAs e pendências de conferência (28/12/2026).
-- Cada revisão tem uma conversa: a equipe escreve (com anexo opcional, ex.: a versão corrigida) e Claude, ChatGPT,
-- Muse e Manus respondem vendo a arte, a análise de cada um e o que os outros disseram. As pendências são os itens
-- marcados para conferir; ficam guardados e entram em toda conversa (a "memória" da revisão).

CREATE TABLE IF NOT EXISTS public.revisao_materiais_mensagens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revisao_id uuid NOT NULL REFERENCES public.revisao_materiais(id) ON DELETE CASCADE,
  autor text NOT NULL CHECK (autor IN ('pessoa','claude','chatgpt','muse','manus')),
  autor_nome text,
  texto text CHECK (texto IS NULL OR length(texto) <= 20000),
  anexo_path text,
  anexo_nome text,
  anexo_mime text,
  anexo_ia_path text,
  anexo_ia_mime text,
  responde_a uuid REFERENCES public.revisao_materiais_mensagens(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'concluido' CHECK (status IN ('rodando','concluido','erro')),
  erro text,
  modelo text,
  custo_usd numeric,
  externo_id text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz,
  CHECK (autor <> 'pessoa' OR (texto IS NOT NULL AND length(btrim(texto)) > 0) OR anexo_path IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS revisao_materiais_mensagens_idx ON public.revisao_materiais_mensagens (revisao_id, created_at);

CREATE TABLE IF NOT EXISTS public.revisao_materiais_pendencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revisao_id uuid NOT NULL REFERENCES public.revisao_materiais(id) ON DELETE CASCADE,
  texto text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 1500),
  categoria text,
  origem text NOT NULL DEFAULT 'pessoa' CHECK (origem IN ('pessoa','claude','chatgpt','muse','manus','conversa')),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','conferido')),
  criado_por uuid,
  autor_nome text,
  conferido_por uuid,
  conferido_nome text,
  conferido_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS revisao_materiais_pendencias_idx ON public.revisao_materiais_pendencias (revisao_id, created_at);

-- Mensagem da equipe: autor e nome vêm do login.
CREATE OR REPLACE FUNCTION public.revisao_materiais_mensagem_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.autor := 'pessoa';
    NEW.created_by := auth.uid();
    NEW.status := 'concluido';
    NEW.created_at := now();
    SELECT p.name INTO NEW.autor_nome FROM public.profiles p WHERE p.user_id = auth.uid() LIMIT 1;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.revisao_materiais_mensagem_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_revisao_materiais_mensagem_autor ON public.revisao_materiais_mensagens;
CREATE TRIGGER trg_revisao_materiais_mensagem_autor BEFORE INSERT ON public.revisao_materiais_mensagens
  FOR EACH ROW EXECUTE FUNCTION public.revisao_materiais_mensagem_autor();

-- Pendência: quem criou e quem conferiu vêm do login.
CREATE OR REPLACE FUNCTION public.revisao_materiais_pendencia_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nome text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  SELECT p.name INTO nome FROM public.profiles p WHERE p.user_id = auth.uid() LIMIT 1;
  IF TG_OP = 'INSERT' THEN
    NEW.criado_por := auth.uid();
    NEW.autor_nome := nome;
    NEW.created_at := now();
    NEW.status := 'pendente';
    NEW.conferido_por := NULL; NEW.conferido_nome := NULL; NEW.conferido_em := NULL;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'conferido' THEN
      NEW.conferido_por := auth.uid(); NEW.conferido_nome := nome; NEW.conferido_em := now();
    ELSE
      NEW.conferido_por := NULL; NEW.conferido_nome := NULL; NEW.conferido_em := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.revisao_materiais_pendencia_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_revisao_materiais_pendencia_autor ON public.revisao_materiais_pendencias;
CREATE TRIGGER trg_revisao_materiais_pendencia_autor BEFORE INSERT OR UPDATE ON public.revisao_materiais_pendencias
  FOR EACH ROW EXECUTE FUNCTION public.revisao_materiais_pendencia_autor();

ALTER TABLE public.revisao_materiais_mensagens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_materiais_mensagens_ler ON public.revisao_materiais_mensagens;
CREATE POLICY revisao_materiais_mensagens_ler ON public.revisao_materiais_mensagens FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_mensagens_criar ON public.revisao_materiais_mensagens;
CREATE POLICY revisao_materiais_mensagens_criar ON public.revisao_materiais_mensagens FOR INSERT TO authenticated
  WITH CHECK (public.menu_liberado('revisao-materiais') AND autor = 'pessoa');
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_materiais_mensagens;
CREATE POLICY "Only active staff" ON public.revisao_materiais_mensagens AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_materiais_mensagens FROM anon, authenticated;
GRANT SELECT ON public.revisao_materiais_mensagens TO authenticated;
GRANT INSERT (revisao_id, texto, anexo_path, anexo_nome, anexo_mime, anexo_ia_path, anexo_ia_mime) ON public.revisao_materiais_mensagens TO authenticated;
GRANT ALL ON public.revisao_materiais_mensagens TO service_role;

ALTER TABLE public.revisao_materiais_pendencias ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_materiais_pendencias_ler ON public.revisao_materiais_pendencias;
CREATE POLICY revisao_materiais_pendencias_ler ON public.revisao_materiais_pendencias FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_pendencias_criar ON public.revisao_materiais_pendencias;
CREATE POLICY revisao_materiais_pendencias_criar ON public.revisao_materiais_pendencias FOR INSERT TO authenticated WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_pendencias_conferir ON public.revisao_materiais_pendencias;
CREATE POLICY revisao_materiais_pendencias_conferir ON public.revisao_materiais_pendencias FOR UPDATE TO authenticated
  USING (public.menu_liberado('revisao-materiais')) WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_pendencias_excluir ON public.revisao_materiais_pendencias;
CREATE POLICY revisao_materiais_pendencias_excluir ON public.revisao_materiais_pendencias FOR DELETE TO authenticated
  USING (public.menu_liberado('revisao-materiais') AND public.revisao_materiais_pode_excluir(criado_por));
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_materiais_pendencias;
CREATE POLICY "Only active staff" ON public.revisao_materiais_pendencias AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_materiais_pendencias FROM anon, authenticated;
GRANT SELECT, DELETE ON public.revisao_materiais_pendencias TO authenticated;
GRANT INSERT (revisao_id, texto, categoria, origem) ON public.revisao_materiais_pendencias TO authenticated;
GRANT UPDATE (status) ON public.revisao_materiais_pendencias TO authenticated;
GRANT ALL ON public.revisao_materiais_pendencias TO service_role;

-- Vídeo (28/12/2026): a arte ou o anexo pode ser um vídeo. ia_path / anexo_ia_path guardam a folha de quadros
-- (Claude e ChatGPT não leem vídeo); Muse e Manus recebem o vídeo original. A duração vai no pedido às IAs.
ALTER TABLE public.revisao_materiais ADD COLUMN IF NOT EXISTS video_duracao numeric;
ALTER TABLE public.revisao_materiais_mensagens ADD COLUMN IF NOT EXISTS anexo_video_duracao numeric;
GRANT INSERT (anexo_video_duracao) ON public.revisao_materiais_mensagens TO authenticated;
