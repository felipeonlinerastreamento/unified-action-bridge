-- Estoque › Acessórios: entrada de unidades (compra/recebimento) com histórico, para o relatório de entradas.
-- O saldo só muda pela função registrar_entrada_acessorio (atômica, guarda saldo antes/depois).
CREATE TABLE IF NOT EXISTS public.accessory_entradas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accessory_id uuid NOT NULL REFERENCES public.accessory_catalog(id) ON DELETE RESTRICT,
  quantidade integer NOT NULL CHECK (quantidade > 0),
  data_entrada date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date,
  nota_fiscal text,
  fornecedor text,
  custo_unitario numeric(12,2) CHECK (custo_unitario IS NULL OR custo_unitario >= 0),
  observacao text,
  saldo_antes integer NOT NULL,
  saldo_depois integer NOT NULL,
  criado_por uuid DEFAULT auth.uid(),
  criado_por_nome text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS accessory_entradas_data_idx ON public.accessory_entradas (data_entrada DESC, criado_em DESC);
CREATE INDEX IF NOT EXISTS accessory_entradas_acc_idx ON public.accessory_entradas (accessory_id);

ALTER TABLE public.accessory_entradas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accessory_entradas_read" ON public.accessory_entradas;
CREATE POLICY "accessory_entradas_read" ON public.accessory_entradas FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.accessory_entradas;
CREATE POLICY "Only active staff" ON public.accessory_entradas AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.accessory_entradas TO authenticated;
GRANT ALL ON public.accessory_entradas TO service_role;

CREATE OR REPLACE FUNCTION public.registrar_entrada_acessorio(
  _accessory uuid, _quantidade integer, _data date DEFAULT NULL, _nota_fiscal text DEFAULT NULL,
  _fornecedor text DEFAULT NULL, _custo_unitario numeric DEFAULT NULL, _observacao text DEFAULT NULL
) RETURNS public.accessory_entradas
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _saldo integer; _nome text; _uname text; _row public.accessory_entradas;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'gestor')) THEN
    RAISE EXCEPTION 'Só admin ou gestor registra entrada de acessórios.';
  END IF;
  IF _quantidade IS NULL OR _quantidade <= 0 THEN RAISE EXCEPTION 'Informe a quantidade (maior que zero).'; END IF;
  SELECT saldo, name INTO _saldo, _nome FROM accessory_catalog WHERE id = _accessory FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acessório não encontrado.'; END IF;
  UPDATE accessory_catalog SET saldo = saldo + _quantidade WHERE id = _accessory;
  SELECT name INTO _uname FROM profiles WHERE user_id = auth.uid() LIMIT 1;
  INSERT INTO accessory_entradas (accessory_id, quantidade, data_entrada, nota_fiscal, fornecedor, custo_unitario, observacao, saldo_antes, saldo_depois, criado_por, criado_por_nome)
  VALUES (_accessory, _quantidade, coalesce(_data, (now() AT TIME ZONE 'America/Sao_Paulo')::date), nullif(trim(_nota_fiscal), ''),
          nullif(trim(_fornecedor), ''), _custo_unitario, nullif(trim(_observacao), ''), _saldo, _saldo + _quantidade, auth.uid(), _uname)
  RETURNING * INTO _row;
  RETURN _row;
END $$;
REVOKE ALL ON FUNCTION public.registrar_entrada_acessorio(uuid, integer, date, text, text, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.registrar_entrada_acessorio(uuid, integer, date, text, text, numeric, text) TO authenticated;
