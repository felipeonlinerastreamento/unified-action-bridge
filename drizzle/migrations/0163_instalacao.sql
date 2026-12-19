-- Aplicações › Instalação: catálogos de instalação (rastreador, câmera, telemetria…) e registro das
-- instalações feitas, com o ponto CAN de cada máquina e o que esse ponto trouxe de informação
-- (ex.: J-R12 numa Caterpillar). Arquivos (PDF do catálogo, fotos do ponto) no bucket privado "instalacao".
-- Acesso = menu "instalacao" (menu_liberado: admin/gestor sempre; setores só quando o grupo libera o menu).
-- Quem tem o menu cria e edita; excluir é de admin/gestor ou de quem criou.

CREATE OR REPLACE FUNCTION public.instalacao_pode_excluir(_criado_por uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.menu_liberado('instalacao')
     AND (_criado_por = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'))
$$;
REVOKE ALL ON FUNCTION public.instalacao_pode_excluir(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.instalacao_pode_excluir(uuid) TO authenticated, service_role;

-- Catálogos de instalação (manual / passo a passo de um equipamento).
CREATE TABLE IF NOT EXISTS public.instalacao_catalogos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL DEFAULT 'rastreador' CHECK (tipo IN ('rastreador','camera','telemetria','sensor','acessorio','outro')),
  fabricante text,
  modelo text NOT NULL,                 -- equipamento: J-R12, câmera DSM…
  titulo text NOT NULL,
  descricao text,                       -- passo a passo, ligações, cuidados
  link text,                            -- vídeo ou manual externo
  ativo boolean NOT NULL DEFAULT true,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Instalações feitas: máquina, equipamento e o ponto CAN.
CREATE TABLE IF NOT EXISTS public.instalacao_registros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_instalacao date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date,
  cliente text,
  placa text,                           -- placa, frota ou identificação da máquina
  maquina_tipo text,                    -- caminhão, máquina pesada, carro…
  maquina_marca text NOT NULL,          -- Caterpillar
  maquina_modelo text,
  maquina_ano text,
  equipamento text NOT NULL,            -- J-R12
  equipamento_serie text,
  catalogo_id uuid REFERENCES public.instalacao_catalogos(id) ON DELETE SET NULL,
  can_ponto text,                       -- onde foi feito o ponto CAN
  can_fios text,                        -- CAN H / CAN L (cores, pinos)
  can_protocolo text,                   -- J1939, FMS…
  can_informacoes text[] NOT NULL DEFAULT '{}',  -- o que o ponto CAN trouxe (lista)
  can_informacoes_obs text,             -- outras informações / o que não veio
  tecnico text,
  observacoes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS instalacao_registros_data_idx ON public.instalacao_registros (data_instalacao DESC);
CREATE INDEX IF NOT EXISTS instalacao_registros_marca_idx ON public.instalacao_registros (lower(maquina_marca));

-- Arquivos de um catálogo ou de uma instalação (pasta catalogos/<id>/ ou registros/<id>/).
CREATE TABLE IF NOT EXISTS public.instalacao_anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  catalogo_id uuid REFERENCES public.instalacao_catalogos(id) ON DELETE CASCADE,
  registro_id uuid REFERENCES public.instalacao_registros(id) ON DELETE CASCADE,
  nome text NOT NULL,
  path text NOT NULL UNIQUE,
  tamanho bigint,
  tipo text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((catalogo_id IS NULL) <> (registro_id IS NULL))
);
CREATE INDEX IF NOT EXISTS instalacao_anexos_catalogo_idx ON public.instalacao_anexos (catalogo_id);
CREATE INDEX IF NOT EXISTS instalacao_anexos_registro_idx ON public.instalacao_anexos (registro_id);

DROP TRIGGER IF EXISTS trg_instalacao_catalogos_updated ON public.instalacao_catalogos;
CREATE TRIGGER trg_instalacao_catalogos_updated BEFORE UPDATE ON public.instalacao_catalogos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS trg_instalacao_registros_updated ON public.instalacao_registros;
CREATE TRIGGER trg_instalacao_registros_updated BEFORE UPDATE ON public.instalacao_registros
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['instalacao_catalogos','instalacao_registros','instalacao_anexos'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_ler', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.menu_liberado(''instalacao''))', t || '_ler', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_criar', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.menu_liberado(''instalacao''))', t || '_criar', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_excluir', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.instalacao_pode_excluir(created_by))', t || '_excluir', t);
    EXECUTE format('DROP POLICY IF EXISTS "Only active staff" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Only active staff" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Editar: catálogos e instalações (anexos não se editam, só se trocam).
DROP POLICY IF EXISTS instalacao_catalogos_editar ON public.instalacao_catalogos;
CREATE POLICY instalacao_catalogos_editar ON public.instalacao_catalogos FOR UPDATE TO authenticated
  USING (public.menu_liberado('instalacao')) WITH CHECK (public.menu_liberado('instalacao'));
DROP POLICY IF EXISTS instalacao_registros_editar ON public.instalacao_registros;
CREATE POLICY instalacao_registros_editar ON public.instalacao_registros FOR UPDATE TO authenticated
  USING (public.menu_liberado('instalacao')) WITH CHECK (public.menu_liberado('instalacao'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.instalacao_catalogos, public.instalacao_registros TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.instalacao_anexos TO authenticated;

-- Arquivos: bucket privado, leitura por link assinado.
INSERT INTO storage.buckets (id, name, public) VALUES ('instalacao', 'instalacao', false)
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "instalacao_arquivos_ler" ON storage.objects;
CREATE POLICY "instalacao_arquivos_ler" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'instalacao' AND public.menu_liberado('instalacao'));
DROP POLICY IF EXISTS "instalacao_arquivos_enviar" ON storage.objects;
CREATE POLICY "instalacao_arquivos_enviar" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'instalacao' AND public.menu_liberado('instalacao'));
DROP POLICY IF EXISTS "instalacao_arquivos_apagar" ON storage.objects;
CREATE POLICY "instalacao_arquivos_apagar" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'instalacao' AND public.menu_liberado('instalacao'));
