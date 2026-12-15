-- 0136 — Lista única dos modelos do Estoque (espelho de equipamentos do GSystem + Disponibilidade Física),
-- usada para vincular os itens de Liberação de Equipamento aos modelos (Configurações › Encaminhamento).
CREATE OR REPLACE FUNCTION public.estoque_modelos()
RETURNS TABLE (modelo text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT DISTINCT m FROM (
    SELECT nullif(trim(raw->>'Modelo'), '') AS m FROM public.gsystem_equipamentos
    UNION
    SELECT nullif(trim(modelo), '') FROM public.estoque_disponibilidade
  ) x
  WHERE m IS NOT NULL
  ORDER BY m
$$;
REVOKE ALL ON FUNCTION public.estoque_modelos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estoque_modelos() TO authenticated, service_role;
