-- Equipe do Online 360 mantida só aqui no Gestão (pedido do Felipe, 28/12/2026; decisão 0115 do Online 360).
-- A regra de quem entra é a mesma da 0110 (equipe ativa; admin/gestor sempre; usuário só de painel nunca; os
-- demais quando um setor deles tem o menu "online360"), agora numa função só, usada pelo menu e pela lista.
CREATE OR REPLACE FUNCTION public.online360_liberado(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    WHEN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = _user_id AND p.is_active) THEN false
    WHEN NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user_id) THEN false
    WHEN public.has_role(_user_id, 'admin') OR public.has_role(_user_id, 'gestor') THEN true
    WHEN EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = _user_id AND p.panel_only = true) THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_sector_assignments usa
      JOIN public.sectors s ON s.id = usa.sector_id
      JOIN public.sector_groups g ON g.id = s.group_id
      WHERE usa.user_id = _user_id AND 'online360' = ANY (g.allowed_menus)
    )
  END
$$;
REVOKE ALL ON FUNCTION public.online360_liberado(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.online360_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.online360_liberado(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.online360_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.online360_allowed() TO authenticated, service_role;

-- Quem está liberado, para o servidor do Online 360: só id, nome, e-mail, perfil e setores. Usuário de cliente
-- e técnico não têm perfil da equipe e ficam de fora; conta bloqueada ou apagada no login também.
CREATE OR REPLACE FUNCTION public.online360_equipe()
RETURNS TABLE (id uuid, nome text, email text, perfil text, setores text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id,
         COALESCE(NULLIF(btrim(p.name), ''), lower(u.email)),
         lower(u.email),
         CASE WHEN public.has_role(u.id, 'admin') THEN 'admin'
              WHEN public.has_role(u.id, 'gestor') THEN 'gestor'
              ELSE 'atendente' END,
         (SELECT string_agg(DISTINCT s.name, ', ' ORDER BY s.name)
            FROM public.user_sector_assignments usa JOIN public.sectors s ON s.id = usa.sector_id
           WHERE usa.user_id = u.id)
    FROM auth.users u
    JOIN public.profiles p ON p.user_id = u.id
   WHERE u.deleted_at IS NULL
     AND (u.banned_until IS NULL OR u.banned_until <= now())
     AND NULLIF(btrim(u.email), '') IS NOT NULL
     AND public.online360_liberado(u.id)
$$;
REVOKE ALL ON FUNCTION public.online360_equipe() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'online360_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO online360_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.online360_equipe() TO online360_app';
  END IF;
END $$;
