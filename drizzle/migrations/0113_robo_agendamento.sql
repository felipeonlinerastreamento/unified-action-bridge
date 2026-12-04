-- Robô de agendamento (modo conversa): coleta serviço, endereço, 3 opções de dia/horário, placas e
-- quem recebe o técnico, calcula a taxa de deslocamento a partir do marco zero de BH (Praça Sete) e entrega a ficha ao Agendamento.
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS agendamento_ativo boolean NOT NULL DEFAULT false,
  -- Ponto zero: Praça Sete (marco zero de Belo Horizonte).
  ADD COLUMN IF NOT EXISTS agendamento_base_endereco text NOT NULL DEFAULT 'Praça Sete de Setembro, Centro, Belo Horizonte - MG',
  ADD COLUMN IF NOT EXISTS agendamento_base_lat double precision DEFAULT -19.919068,
  ADD COLUMN IF NOT EXISTS agendamento_base_lng double precision DEFAULT -43.938575,
  ADD COLUMN IF NOT EXISTS agendamento_raio_km numeric NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS agendamento_valor_km numeric,
  ADD COLUMN IF NOT EXISTS agendamento_ida_volta boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.bot_agendamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid,
  channel_id uuid,
  company_id uuid,
  cliente_nome text,
  servico text NOT NULL CHECK (servico IN ('instalacao', 'manutencao', 'retirada')),
  endereco text NOT NULL,
  lat double precision,
  lng double precision,
  distancia_km numeric,
  distancia_estimada boolean NOT NULL DEFAULT false,   -- linha reta × 1,3 (sem rota pela estrada)
  km_cobrados numeric,
  taxa_valor numeric,
  aceite_taxa boolean NOT NULL DEFAULT false,
  opcoes jsonb NOT NULL DEFAULT '[]',                   -- [{data: 'AAAA-MM-DD', horario: '8h às 12h'}]
  placas text[] NOT NULL DEFAULT '{}',
  contato_nome text,
  contato_telefone text,
  observacoes text,
  resumo text,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'agendado', 'cancelado')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  tratado_por uuid,
  tratado_em timestamptz,
  obs_tratativa text
);
CREATE INDEX IF NOT EXISTS bot_agendamentos_status_idx ON public.bot_agendamentos (status, criado_em DESC);

ALTER TABLE public.bot_agendamentos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Equipe lê agendamentos do robô" ON public.bot_agendamentos;
CREATE POLICY "Equipe lê agendamentos do robô" ON public.bot_agendamentos FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Equipe trata agendamentos do robô" ON public.bot_agendamentos;
CREATE POLICY "Equipe trata agendamentos do robô" ON public.bot_agendamentos FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Only active staff" ON public.bot_agendamentos;
CREATE POLICY "Only active staff" ON public.bot_agendamentos AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
GRANT SELECT, UPDATE ON public.bot_agendamentos TO authenticated;
GRANT ALL ON public.bot_agendamentos TO service_role;
