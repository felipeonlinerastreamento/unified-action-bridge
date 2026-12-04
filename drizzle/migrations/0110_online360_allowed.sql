-- Online 360 dentro do Gestão (Aplicações › Online 360): quem pode entrar no Online 360 pelo menu, sem senha.
-- Mesma regra dos outros aplicativos (ver reconnect_allowed): equipe ativa; admin/gestor sempre;
-- usuário só de painel nunca; os demais quando um setor deles tem o menu "online360" liberado.
CREATE OR REPLACE FUNCTION public.online360_allowed()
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
      WHERE usa.user_id = auth.uid() AND 'online360' = ANY (g.allowed_menus)
    )
  END
$$;
REVOKE ALL ON FUNCTION public.online360_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.online360_allowed() TO authenticated, service_role;
