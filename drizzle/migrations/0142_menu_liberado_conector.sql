-- Conector do Claude (MCP): mesma regra de menus da tela, agora também no servidor.
-- menu_liberado(slug) responde se o usuário conectado pode usar o menu, igual a useUserPermissions:
--   equipe ativa; admin/gestor sempre; "Apenas Painel TV" só painel-tv e central;
--   setor com allowed_menus configurado → só os menus listados (união dos setores);
--   nenhum setor com restrição → menus padrão de operador (DEFAULT_OPERATOR_MENUS: central, abas do CRM,
--   contatos, empresas, atendimentos, chat-operadores, assistente-ia).
-- Assim um setor "Estoque" com só o menu estoque usa as ferramentas de estoque do Claude e nada mais.
CREATE OR REPLACE FUNCTION public.menu_liberado(_slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR _slug IS NULL THEN false
    WHEN NOT public.is_active_staff() THEN false
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor') THEN true
    WHEN EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.panel_only = true)
      THEN _slug IN ('painel-tv', 'central')
    WHEN EXISTS (
      SELECT 1 FROM public.user_sector_assignments usa
      JOIN public.sectors s ON s.id = usa.sector_id
      JOIN public.sector_groups g ON g.id = s.group_id
      WHERE usa.user_id = auth.uid() AND g.allowed_menus IS NOT NULL
    ) THEN EXISTS (
      SELECT 1 FROM public.user_sector_assignments usa
      JOIN public.sectors s ON s.id = usa.sector_id
      JOIN public.sector_groups g ON g.id = s.group_id
      WHERE usa.user_id = auth.uid() AND _slug = ANY (g.allowed_menus)
    )
    ELSE _slug IN ('central', 'contatos', 'empresas', 'atendimentos', 'chat-operadores', 'assistente-ia') OR _slug LIKE 'crm.%'
  END
$$;
REVOKE ALL ON FUNCTION public.menu_liberado(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.menu_liberado(text) TO authenticated, service_role;
