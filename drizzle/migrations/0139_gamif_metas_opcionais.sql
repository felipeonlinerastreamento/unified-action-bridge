-- Gamificação › Metas opcionais: o gestor monta um cardápio de metas; o colaborador escolhe,
-- aceita e tem prazo. Ao vencer, a meta paga a recompensa (moedas e XP), paga parte dela
-- (atingiu um mínimo) ou desconta moedas (ficou abaixo do piso), conforme a regra da opção.
-- Esta migração cria só a CONFIGURAÇÃO (cardápio + chave de liberação, desligada).
-- O aceite pelo colaborador e a apuração ficam para depois da liberação.

CREATE TABLE IF NOT EXISTS public.gamif_metas_config (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  liberado boolean NOT NULL DEFAULT false,       -- só o gestor vê até ligar
  max_simultaneas integer NOT NULL DEFAULT 2 CHECK (max_simultaneas BETWEEN 1 AND 10),
  saldo_nunca_negativo boolean NOT NULL DEFAULT true,  -- desconto limitado ao saldo de moedas
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.gamif_metas_config (id) VALUES ('default') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.gamif_metas_opcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL CHECK (length(trim(titulo)) >= 3),
  descricao text,
  indicador text NOT NULL,                        -- catálogo INDICADORES_META em src/lib/gamif-metas.ts
  alvo numeric NOT NULL CHECK (alvo > 0),
  prazo_dias integer NOT NULL DEFAULT 7 CHECK (prazo_dias BETWEEN 1 AND 90),
  recompensa_moedas integer NOT NULL DEFAULT 0 CHECK (recompensa_moedas >= 0),
  recompensa_xp integer NOT NULL DEFAULT 0 CHECK (recompensa_xp >= 0),
  parcial_minimo_pct integer CHECK (parcial_minimo_pct BETWEEN 1 AND 99),   -- null = sem recompensa parcial
  penalidade_moedas integer NOT NULL DEFAULT 0 CHECK (penalidade_moedas >= 0),
  penalidade_abaixo_pct integer NOT NULL DEFAULT 50 CHECK (penalidade_abaixo_pct BETWEEN 1 AND 100),
  setores uuid[] NOT NULL DEFAULT '{}',           -- vazio = todos os setores
  vagas integer CHECK (vagas IS NULL OR vagas > 0),  -- quantas pessoas podem pegar ao mesmo tempo
  ativo boolean NOT NULL DEFAULT true,
  criado_por uuid DEFAULT auth.uid(),
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Metas aceitas (preenchida depois da liberação). Guarda a regra congelada no aceite.
CREATE TABLE IF NOT EXISTS public.gamif_metas_aceitas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opcao_id uuid REFERENCES public.gamif_metas_opcoes(id) ON DELETE SET NULL,
  user_id uuid NOT NULL,
  regra jsonb NOT NULL,                           -- cópia da opção no momento do aceite
  aceita_em timestamptz NOT NULL DEFAULT now(),
  vence_em timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'em_andamento'
    CHECK (status IN ('em_andamento', 'atingida', 'parcial', 'nao_atingida', 'desistiu', 'cancelada')),
  resultado numeric,
  percentual numeric,
  moedas integer,                                 -- lançado ao apurar (negativo = desconto)
  xp integer,
  entry_id uuid,
  apurada_em timestamptz
);
CREATE INDEX IF NOT EXISTS gamif_metas_aceitas_user_idx ON public.gamif_metas_aceitas (user_id, status);

ALTER TABLE public.gamif_metas_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamif_metas_opcoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamif_metas_aceitas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Equipe lê config de metas" ON public.gamif_metas_config;
CREATE POLICY "Equipe lê config de metas" ON public.gamif_metas_config FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Gestor altera config de metas" ON public.gamif_metas_config;
CREATE POLICY "Gestor altera config de metas" ON public.gamif_metas_config FOR UPDATE TO authenticated
  USING (public.gamif_is_manager()) WITH CHECK (public.gamif_is_manager());

DROP POLICY IF EXISTS "Gestor gerencia metas" ON public.gamif_metas_opcoes;
CREATE POLICY "Gestor gerencia metas" ON public.gamif_metas_opcoes FOR ALL TO authenticated
  USING (public.gamif_is_manager()) WITH CHECK (public.gamif_is_manager());
DROP POLICY IF EXISTS "Colaborador vê metas liberadas" ON public.gamif_metas_opcoes;
CREATE POLICY "Colaborador vê metas liberadas" ON public.gamif_metas_opcoes FOR SELECT TO authenticated
  USING (ativo AND EXISTS (SELECT 1 FROM public.gamif_metas_config c WHERE c.liberado));

DROP POLICY IF EXISTS "Vê as próprias metas" ON public.gamif_metas_aceitas;
CREATE POLICY "Vê as próprias metas" ON public.gamif_metas_aceitas FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.gamif_is_manager());
DROP POLICY IF EXISTS "Gestor gerencia metas aceitas" ON public.gamif_metas_aceitas;
CREATE POLICY "Gestor gerencia metas aceitas" ON public.gamif_metas_aceitas FOR ALL TO authenticated
  USING (public.gamif_is_manager()) WITH CHECK (public.gamif_is_manager());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gamif_metas_config', 'gamif_metas_opcoes', 'gamif_metas_aceitas'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Only active staff', t);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())', 'Only active staff', t);
  END LOOP;
END $$;

GRANT SELECT, UPDATE ON public.gamif_metas_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gamif_metas_opcoes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gamif_metas_aceitas TO authenticated;
GRANT ALL ON public.gamif_metas_config, public.gamif_metas_opcoes, public.gamif_metas_aceitas TO service_role;
