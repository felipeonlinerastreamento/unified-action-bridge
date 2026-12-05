-- Comunicados internos: o gestor publica, cada destinatário confirma que leu ("ciente").
-- Editar o texto de um comunicado publicado cria uma nova versão e pede ciência de novo.
CREATE TABLE IF NOT EXISTS public.comunicados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL CHECK (length(titulo) BETWEEN 1 AND 200),
  corpo text NOT NULL DEFAULT '',
  -- [{ "path": "<id>/arquivo.pdf", "nome": "arquivo.pdf", "tamanho": 1234 }] no bucket privado `comunicados`
  anexos jsonb NOT NULL DEFAULT '[]'::jsonb,
  destino text NOT NULL DEFAULT 'todos' CHECK (destino IN ('todos', 'setores', 'usuarios')),
  destino_setores uuid[] NOT NULL DEFAULT '{}',
  destino_usuarios uuid[] NOT NULL DEFAULT '{}',
  prazo date,
  exige_ao_entrar boolean NOT NULL DEFAULT false,
  versao int NOT NULL DEFAULT 1,
  arquivado boolean NOT NULL DEFAULT false,
  criado_por uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comunicados_created_idx ON public.comunicados (created_at DESC);

CREATE TABLE IF NOT EXISTS public.comunicado_leituras (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comunicado_id uuid NOT NULL REFERENCES public.comunicados(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  versao int NOT NULL,
  aberto_em timestamptz NOT NULL DEFAULT now(),
  ciente_em timestamptz,
  UNIQUE (comunicado_id, user_id, versao)
);
CREATE INDEX IF NOT EXISTS comunicado_leituras_user_idx ON public.comunicado_leituras (user_id);

-- Quem pode publicar: admin ou gestor.
CREATE OR REPLACE FUNCTION public.comunicados_pode_publicar()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor')
$$;

-- O comunicado é para este usuário?
CREATE OR REPLACE FUNCTION public.comunicado_e_para(_c public.comunicados, _uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE _c.destino
    WHEN 'todos' THEN true
    WHEN 'usuarios' THEN _uid = ANY (_c.destino_usuarios)
    WHEN 'setores' THEN EXISTS (
      SELECT 1 FROM public.user_sector_assignments a
      WHERE a.user_id = _uid AND a.sector_id = ANY (_c.destino_setores))
    ELSE false END
$$;

-- Nova versão quando título, texto ou anexos mudam: todos precisam dar ciência de novo.
CREATE OR REPLACE FUNCTION public.comunicados_versionar()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.titulo IS DISTINCT FROM OLD.titulo OR NEW.corpo IS DISTINCT FROM OLD.corpo OR NEW.anexos IS DISTINCT FROM OLD.anexos THEN
    NEW.versao := OLD.versao + 1;
  ELSE
    NEW.versao := OLD.versao;
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_comunicados_versionar ON public.comunicados;
CREATE TRIGGER trg_comunicados_versionar BEFORE UPDATE ON public.comunicados
  FOR EACH ROW EXECUTE FUNCTION public.comunicados_versionar();

-- Ciência é definitiva: não volta atrás e não muda de dono.
CREATE OR REPLACE FUNCTION public.comunicado_leituras_protege()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.ciente_em IS NOT NULL THEN NEW.ciente_em := OLD.ciente_em; END IF;
  NEW.user_id := OLD.user_id; NEW.comunicado_id := OLD.comunicado_id; NEW.versao := OLD.versao; NEW.aberto_em := OLD.aberto_em;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_comunicado_leituras_protege ON public.comunicado_leituras;
CREATE TRIGGER trg_comunicado_leituras_protege BEFORE UPDATE ON public.comunicado_leituras
  FOR EACH ROW EXECUTE FUNCTION public.comunicado_leituras_protege();

-- Aviso no sino para os destinatários quando publica ou muda de versão.
CREATE OR REPLACE FUNCTION public.comunicados_notificar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.arquivado OR (TG_OP = 'UPDATE' AND NEW.versao = OLD.versao) THEN RETURN NEW; END IF;
  INSERT INTO public.notifications (user_id, type, title, message, metadata, show_as_popup)
  SELECT p.user_id, 'comunicado',
    CASE WHEN TG_OP = 'INSERT' THEN 'Novo comunicado interno' ELSE 'Comunicado atualizado' END,
    NEW.titulo, jsonb_build_object('comunicado_id', NEW.id, 'link', '/comunicados?id=' || NEW.id), true
  FROM public.profiles p
  WHERE p.is_active AND p.user_id IS DISTINCT FROM auth.uid() AND public.comunicado_e_para(NEW, p.user_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_comunicados_notificar ON public.comunicados;
CREATE TRIGGER trg_comunicados_notificar AFTER INSERT OR UPDATE ON public.comunicados
  FOR EACH ROW EXECUTE FUNCTION public.comunicados_notificar();

ALTER TABLE public.comunicados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comunicado_leituras ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "comunicados_ler" ON public.comunicados;
CREATE POLICY "comunicados_ler" ON public.comunicados FOR SELECT TO authenticated
  USING (public.comunicados_pode_publicar() OR (NOT arquivado AND public.comunicado_e_para(comunicados, auth.uid())));
DROP POLICY IF EXISTS "comunicados_publicar" ON public.comunicados;
CREATE POLICY "comunicados_publicar" ON public.comunicados FOR ALL TO authenticated
  USING (public.comunicados_pode_publicar()) WITH CHECK (public.comunicados_pode_publicar());
DROP POLICY IF EXISTS "Only active staff" ON public.comunicados;
CREATE POLICY "Only active staff" ON public.comunicados AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

DROP POLICY IF EXISTS "leituras_ler" ON public.comunicado_leituras;
CREATE POLICY "leituras_ler" ON public.comunicado_leituras FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.comunicados_pode_publicar());
DROP POLICY IF EXISTS "leituras_proprias" ON public.comunicado_leituras;
CREATE POLICY "leituras_proprias" ON public.comunicado_leituras FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.comunicados c WHERE c.id = comunicado_id AND c.versao = versao AND public.comunicado_e_para(c, auth.uid())));
DROP POLICY IF EXISTS "leituras_atualizar" ON public.comunicado_leituras;
CREATE POLICY "leituras_atualizar" ON public.comunicado_leituras FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Only active staff" ON public.comunicado_leituras;
CREATE POLICY "Only active staff" ON public.comunicado_leituras AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.comunicados TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.comunicado_leituras TO authenticated;
GRANT ALL ON public.comunicados, public.comunicado_leituras TO service_role;
GRANT EXECUTE ON FUNCTION public.comunicados_pode_publicar() TO authenticated;
GRANT EXECUTE ON FUNCTION public.comunicado_e_para(public.comunicados, uuid) TO authenticated;

-- Anexos: bucket privado; leitura por link assinado (feito no navegador pelo próprio usuário).
INSERT INTO storage.buckets (id, name, public) VALUES ('comunicados', 'comunicados', false)
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "comunicados_anexos_ler" ON storage.objects;
CREATE POLICY "comunicados_anexos_ler" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'comunicados' AND public.is_active_staff());
DROP POLICY IF EXISTS "comunicados_anexos_enviar" ON storage.objects;
CREATE POLICY "comunicados_anexos_enviar" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'comunicados' AND public.comunicados_pode_publicar());
DROP POLICY IF EXISTS "comunicados_anexos_apagar" ON storage.objects;
CREATE POLICY "comunicados_anexos_apagar" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'comunicados' AND public.comunicados_pode_publicar());
