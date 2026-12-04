-- Central de Agendamento: operadores precisam saber de qual empresa é cada canal (rótulo "Seu Instalador"),
-- mas a tabela channels guarda tokens e só a gerência lê. Esta função devolve só id e empresa.
CREATE OR REPLACE FUNCTION public.list_channel_empresas()
RETURNS TABLE (id uuid, empresa text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, NULLIF(btrim(COALESCE(c.empresa, '')), '') FROM public.channels c WHERE auth.uid() IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.list_channel_empresas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_channel_empresas() TO authenticated;
