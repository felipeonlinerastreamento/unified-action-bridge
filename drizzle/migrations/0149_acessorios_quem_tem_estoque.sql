-- Catálogo de Acessórios: cadastrar item e registrar entrada no estoque passa a valer para
-- quem tem o menu Estoque liberado (setor/grupo em Configurações › Usuários), não só admin/gestor.
-- Pedido de 15/12/2026 (usuário Kauã, Laboratório). admin e gestor continuam podendo (menu_liberado já os inclui).
CREATE OR REPLACE FUNCTION public.pode_editar_estoque()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$ SELECT public.menu_liberado('estoque') $$;
GRANT EXECUTE ON FUNCTION public.pode_editar_estoque() TO authenticated;

DROP POLICY IF EXISTS "managers write accessories" ON public.accessory_catalog;
CREATE POLICY "managers write accessories" ON public.accessory_catalog FOR ALL TO authenticated
  USING ((SELECT public.pode_editar_estoque())) WITH CHECK ((SELECT public.pode_editar_estoque()));

CREATE OR REPLACE FUNCTION public.registrar_entrada_acessorio(_accessory uuid, _quantidade integer, _data date DEFAULT NULL::date, _nota_fiscal text DEFAULT NULL::text, _fornecedor text DEFAULT NULL::text, _custo_unitario numeric DEFAULT NULL::numeric, _observacao text DEFAULT NULL::text)
 RETURNS accessory_entradas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _saldo integer; _nome text; _uname text; _row public.accessory_entradas;
BEGIN
  IF NOT public.pode_editar_estoque() THEN
    RAISE EXCEPTION 'Só quem tem acesso ao menu Estoque registra entrada de acessórios.';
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
END $function$;
