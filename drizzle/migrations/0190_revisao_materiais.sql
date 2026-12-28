-- Aplicações › Revisão de materiais (28/12/2026): a equipe envia uma arte (imagem ou PDF) e Claude, ChatGPT, Muse e Manus
-- conferem a mesma peça; as respostas ficam lado a lado e guardadas. Acesso pelo menu "revisao-materiais" (menu_liberado).
-- As chaves das IAs ficam em integracoes_segredos (Configurações › Integrações); aqui só ficam as revisões e as regras da marca.

CREATE TABLE IF NOT EXISTS public.revisao_materiais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  contexto text CHECK (contexto IS NULL OR length(contexto) <= 2000),
  verificacoes text[] NOT NULL DEFAULT '{}',
  provedores text[] NOT NULL DEFAULT '{}',
  arquivo_path text NOT NULL,
  arquivo_nome text NOT NULL,
  arquivo_mime text NOT NULL,
  ia_path text NOT NULL,
  ia_mime text NOT NULL,
  created_by uuid,
  autor_nome text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS revisao_materiais_criada_idx ON public.revisao_materiais (created_at DESC);

-- Uma resposta por IA e revisão. Só o servidor escreve (service role); a equipe lê.
CREATE TABLE IF NOT EXISTS public.revisao_materiais_respostas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revisao_id uuid NOT NULL REFERENCES public.revisao_materiais(id) ON DELETE CASCADE,
  provedor text NOT NULL CHECK (provedor IN ('claude','chatgpt','muse','manus')),
  modelo text,
  status text NOT NULL DEFAULT 'rodando' CHECK (status IN ('rodando','concluido','erro')),
  resultado jsonb,
  texto text,
  erro text,
  custo_usd numeric,
  creditos integer,
  externo_id text,
  externo_url text,
  iniciado_em timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz,
  UNIQUE (revisao_id, provedor)
);

-- Regras da marca e dados corretos (linha única), editados por admin/gestor na tela.
CREATE TABLE IF NOT EXISTS public.revisao_materiais_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  regras_marca text NOT NULL DEFAULT '',
  dados_corretos text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.revisao_materiais_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- Autor vem do login, não da tela.
CREATE OR REPLACE FUNCTION public.revisao_materiais_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
    NEW.created_at := now();
    SELECT p.name INTO NEW.autor_nome FROM public.profiles p WHERE p.user_id = auth.uid() LIMIT 1;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.revisao_materiais_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_revisao_materiais_autor ON public.revisao_materiais;
CREATE TRIGGER trg_revisao_materiais_autor BEFORE INSERT ON public.revisao_materiais
  FOR EACH ROW EXECUTE FUNCTION public.revisao_materiais_autor();

-- Admin/gestor ou quem fez a revisão pode apagá-la.
CREATE OR REPLACE FUNCTION public.revisao_materiais_pode_excluir(_autor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    _autor = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor')
  )
$$;
REVOKE ALL ON FUNCTION public.revisao_materiais_pode_excluir(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revisao_materiais_pode_excluir(uuid) TO authenticated;

ALTER TABLE public.revisao_materiais ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_materiais_ler ON public.revisao_materiais;
CREATE POLICY revisao_materiais_ler ON public.revisao_materiais FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_criar ON public.revisao_materiais;
CREATE POLICY revisao_materiais_criar ON public.revisao_materiais FOR INSERT TO authenticated WITH CHECK (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_excluir ON public.revisao_materiais;
CREATE POLICY revisao_materiais_excluir ON public.revisao_materiais FOR DELETE TO authenticated
  USING (public.menu_liberado('revisao-materiais') AND public.revisao_materiais_pode_excluir(created_by));
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_materiais;
CREATE POLICY "Only active staff" ON public.revisao_materiais AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_materiais FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.revisao_materiais TO authenticated;
GRANT ALL ON public.revisao_materiais TO service_role;

ALTER TABLE public.revisao_materiais_respostas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_materiais_respostas_ler ON public.revisao_materiais_respostas;
CREATE POLICY revisao_materiais_respostas_ler ON public.revisao_materiais_respostas FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_materiais_respostas;
CREATE POLICY "Only active staff" ON public.revisao_materiais_respostas AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_materiais_respostas FROM anon, authenticated;
GRANT SELECT ON public.revisao_materiais_respostas TO authenticated;
GRANT ALL ON public.revisao_materiais_respostas TO service_role;

ALTER TABLE public.revisao_materiais_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS revisao_materiais_config_ler ON public.revisao_materiais_config;
CREATE POLICY revisao_materiais_config_ler ON public.revisao_materiais_config FOR SELECT TO authenticated USING (public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS revisao_materiais_config_editar ON public.revisao_materiais_config;
CREATE POLICY revisao_materiais_config_editar ON public.revisao_materiais_config FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'));
DROP POLICY IF EXISTS "Only active staff" ON public.revisao_materiais_config;
CREATE POLICY "Only active staff" ON public.revisao_materiais_config AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
REVOKE ALL ON public.revisao_materiais_config FROM anon, authenticated;
GRANT SELECT, UPDATE (regras_marca, dados_corretos, updated_by, updated_at) ON public.revisao_materiais_config TO authenticated;
GRANT ALL ON public.revisao_materiais_config TO service_role;

-- Arquivos: bucket privado, leitura por link assinado.
INSERT INTO storage.buckets (id, name, public) VALUES ('revisao-materiais', 'revisao-materiais', false)
  ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "revisao_materiais_arquivos_ler" ON storage.objects;
CREATE POLICY "revisao_materiais_arquivos_ler" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'revisao-materiais' AND public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS "revisao_materiais_arquivos_enviar" ON storage.objects;
CREATE POLICY "revisao_materiais_arquivos_enviar" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'revisao-materiais' AND public.menu_liberado('revisao-materiais'));
DROP POLICY IF EXISTS "revisao_materiais_arquivos_apagar" ON storage.objects;
CREATE POLICY "revisao_materiais_arquivos_apagar" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'revisao-materiais' AND public.menu_liberado('revisao-materiais'));
