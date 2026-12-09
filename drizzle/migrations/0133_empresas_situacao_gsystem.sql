-- Situação da empresa pelo GSystem (pedido do Felipe, 09/12): cliente inativo no GSystem fica inativo no Gestão
-- (aba Inativos em Contatos › Empresas). A ligação é pelo CNPJ/CPF com fin_clientes, que guarda a situação lida
-- do GSystem (atualizada junto com a carteira/faturas).

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS situacao_gsystem text,
  ADD COLUMN IF NOT EXISTS situacao_gsystem_em timestamptz;

CREATE OR REPLACE FUNCTION public.sincronizar_situacao_empresas() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n integer;
BEGIN
  UPDATE public.companies c
     SET is_active = f.ativo_gsystem,
         situacao_gsystem = f.situacao_gsystem,
         situacao_gsystem_em = now()
    FROM public.fin_clientes f
   WHERE regexp_replace(coalesce(c.cnpj, ''), '\D', '', 'g') = f.documento
     AND f.documento <> ''
     AND f.ativo_gsystem IS NOT NULL
     AND (c.is_active IS DISTINCT FROM f.ativo_gsystem OR c.situacao_gsystem IS DISTINCT FROM f.situacao_gsystem);
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.sincronizar_situacao_empresas() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sincronizar_situacao_empresas() TO service_role;

SELECT public.sincronizar_situacao_empresas();
