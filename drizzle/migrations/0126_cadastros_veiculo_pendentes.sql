-- Instalação em placa nova pela conversa (menu Ações): o operador informa só placa, modelo e equipamento.
-- O cadastro fica pendente, o protocolo da conversa é finalizado obrigatoriamente "A resolver" e, em
-- Atendimentos, alguém completa os dados comerciais (plano, mensalidade, vencimento…) e envia ao GSystem.

CREATE TABLE IF NOT EXISTS public.cadastros_veiculo_pendentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid,
  ticket_id uuid REFERENCES public.service_tickets(id) ON DELETE SET NULL,
  placa text NOT NULL CHECK (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  marca_modelo text NOT NULL,
  equipamento_codigo bigint NOT NULL,
  equipamento_serie text NOT NULL,
  chip text,
  cliente_doc text,
  cliente_nome text,
  observacao text,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviado', 'cancelado')),
  dados jsonb,
  erro text,
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  enviado_por uuid,
  enviado_em timestamptz
);

CREATE INDEX IF NOT EXISTS cadastros_veiculo_pendentes_chat_idx ON public.cadastros_veiculo_pendentes (chat_id) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS cadastros_veiculo_pendentes_ticket_idx ON public.cadastros_veiculo_pendentes (ticket_id);
-- Uma pendência aberta por placa.
CREATE UNIQUE INDEX IF NOT EXISTS cadastros_veiculo_pendentes_placa_uq ON public.cadastros_veiculo_pendentes (placa) WHERE status = 'pendente';

ALTER TABLE public.cadastros_veiculo_pendentes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cadastros_veiculo_pendentes_staff" ON public.cadastros_veiculo_pendentes;
CREATE POLICY "cadastros_veiculo_pendentes_staff" ON public.cadastros_veiculo_pendentes FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.cadastros_veiculo_pendentes;
CREATE POLICY "Only active staff" ON public.cadastros_veiculo_pendentes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE ON public.cadastros_veiculo_pendentes TO authenticated;
GRANT ALL ON public.cadastros_veiculo_pendentes TO service_role;
