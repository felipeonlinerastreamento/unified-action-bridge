-- Relatórios › Uso do Online 360 (por cliente): conversas, checklists, mensagens e gasto de IA de cada cliente
-- do Online 360, com a simulação da cobrança por uso. O Online 360 registra e entrega só totais (decisão 0114
-- de lá); aqui ficam as regras do pacote, que começam SEM preço: nada é cobrado nem enviado ao GSystem.
-- Acesso: só quem tem acesso ao Financeiro (can_access_finance()), como os custos do sistema.

CREATE TABLE IF NOT EXISTS public.uso_robo_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  preco_placa numeric(10,2) CHECK (preco_placa >= 0),            -- R$ por placa por mês (vazio = sem preço definido)
  usos_placa numeric(8,2) CHECK (usos_placa >= 0),               -- usos incluídos por placa por mês
  faixas jsonb NOT NULL DEFAULT '[]'::jsonb,                     -- excedente: [{"ate": 500, "preco": 1}, {"ate": null, "preco": 1}]
  inicio_mes text CHECK (inicio_mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),-- a sobra só passa de um mês para o outro a partir daqui
  itens_checklist_curto integer NOT NULL DEFAULT 15 CHECK (itens_checklist_curto BETWEEN 1 AND 500),
  usos_checklist_longo integer NOT NULL DEFAULT 4 CHECK (usos_checklist_longo BETWEEN 1 AND 100),
  preco_mensagem numeric(10,4) NOT NULL DEFAULT 0.035 CHECK (preco_mensagem >= 0), -- R$ por mensagem entregue (estimativa)
  mensagens_gratis integer NOT NULL DEFAULT 1000 CHECK (mensagens_gratis >= 0),    -- por mês, para o número todo
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.uso_robo_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Ajuste por cliente do Online 360 (id de lá): placas contratadas e teto do excedente que o cliente escolheu.
CREATE TABLE IF NOT EXISTS public.uso_robo_clientes (
  cliente_id uuid PRIMARY KEY,
  placas integer CHECK (placas >= 0),                            -- vazio = placas ativas no Online 360
  teto_excedente numeric(12,2) CHECK (teto_excedente >= 0),      -- R$ por mês; vazio = sem teto
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['uso_robo_config', 'uso_robo_clientes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "uso_robo_financeiro" ON public.%I', t);
    EXECUTE format('CREATE POLICY "uso_robo_financeiro" ON public.%I FOR ALL TO authenticated USING (public.can_access_finance()) WITH CHECK (public.can_access_finance())', t);
    EXECUTE format('DROP POLICY IF EXISTS "Only active staff" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Only active staff" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT SELECT, UPDATE ON public.uso_robo_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.uso_robo_clientes TO authenticated;

-- Ponte com o Online 360 (mesmo banco, esquema dele): só totais por mês e cliente. Antes de o Online 360 publicar
-- a parte dele, responde disponivel = false e a tela avisa. Só o servidor chama (service_role).
CREATE OR REPLACE FUNCTION public.online360_uso(p_desde date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE mensal jsonb; ia jsonb;
BEGIN
  IF to_regprocedure('online360.gestao_uso_mensal(date)') IS NULL OR to_regprocedure('online360.gestao_uso_ia(date)') IS NULL THEN
    RETURN jsonb_build_object('disponivel', false, 'mensal', '[]'::jsonb, 'ia', '[]'::jsonb);
  END IF;
  EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) FROM online360.gestao_uso_mensal($1) x' INTO mensal USING p_desde;
  EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) FROM online360.gestao_uso_ia($1) x' INTO ia USING p_desde;
  RETURN jsonb_build_object('disponivel', true, 'mensal', mensal, 'ia', ia);
END $$;
REVOKE ALL ON FUNCTION public.online360_uso(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.online360_uso(date) TO service_role;
