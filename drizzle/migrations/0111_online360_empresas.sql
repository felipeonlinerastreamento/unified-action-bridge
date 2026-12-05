-- Online 360 no mesmo banco (esquema online360, decisões 0095/0096 do Online 360): o 360 liga cada cliente
-- dele a uma empresa do Gestão. Esta função entrega só id, nome e CNPJ (só dígitos) das empresas, e só para
-- os usuários do Online 360; nada mais do Gestão fica visível para eles.
CREATE OR REPLACE FUNCTION public.online360_empresas()
RETURNS TABLE (id uuid, nome text, cnpj text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.name, NULLIF(regexp_replace(COALESCE(c.cnpj, ''), '\D', '', 'g'), '')
    FROM public.companies c
$$;
REVOKE ALL ON FUNCTION public.online360_empresas() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'online360_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO online360_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.online360_empresas() TO online360_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'online360_admin') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO online360_admin';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.online360_empresas() TO online360_admin';
  END IF;
END $$;
