-- Central de Agendamento (pedido do Felipe, 04/12/2026).
-- O número do Seu Instalador vira mais um canal Z-API do Gestão, marcado com a empresa "Seu Instalador".
-- A tela Central de Agendamento junta as conversas da Online no setor Agendamento com todas as do Seu Instalador.
-- O Chat principal continua igual e não mostra os canais do Seu Instalador.

ALTER TABLE public.channels
  ADD COLUMN IF NOT EXISTS empresa text NOT NULL DEFAULT 'online';
DO $$ BEGIN
  ALTER TABLE public.channels ADD CONSTRAINT channels_empresa_check CHECK (empresa IN ('online', 'seu_instalador'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON COLUMN public.channels.empresa IS
  'Empresa dona do número: online (Chat principal) ou seu_instalador (só na Central de Agendamento).';

-- Quem pode abrir a Central de Agendamento: mesma regra dos outros menus liberados por setor
-- (ver online360_allowed): equipe ativa; admin/gestor sempre; usuário só de painel nunca;
-- os demais quando um grupo de setor deles tem o menu "central-agendamento".
CREATE OR REPLACE FUNCTION public.central_agendamento_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN NOT public.is_active_staff() THEN false
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor') THEN true
    WHEN EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.panel_only = true) THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_sector_assignments usa
      JOIN public.sectors s ON s.id = usa.sector_id
      JOIN public.sector_groups g ON g.id = s.group_id
      WHERE usa.user_id = auth.uid() AND 'central-agendamento' = ANY (g.allowed_menus)
    )
  END
$$;
REVOKE ALL ON FUNCTION public.central_agendamento_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.central_agendamento_allowed() TO authenticated, service_role;

-- Canais que o Chat principal e as telas da Online enxergam: só os da Online (e em ordem fixa,
-- porque várias telas usam o primeiro canal da lista para iniciar conversa).
CREATE OR REPLACE FUNCTION public.list_channels_safe()
RETURNS TABLE (
  id uuid,
  name text,
  platform text,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id, name, platform, is_active, created_at, updated_at
  FROM public.channels
  WHERE empresa = 'online'
    AND (
      has_role(auth.uid(), 'admin'::app_role)
      OR has_role(auth.uid(), 'gestor'::app_role)
      OR has_role(auth.uid(), 'atendente'::app_role)
    )
  ORDER BY created_at;
$$;
REVOKE ALL ON FUNCTION public.list_channels_safe() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_channels_safe() TO authenticated;

-- Lista da Central: conversas por setor.
CREATE INDEX IF NOT EXISTS zapi_chats_sector_status_idx ON public.zapi_chats (sector_name, status);
