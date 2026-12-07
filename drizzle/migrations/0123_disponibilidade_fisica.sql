-- Estoque › Disponibilidade Física: situação de cada equipamento no laboratório/estoque.
--   entregue_base  → técnico devolveu na base (vem do Seu Instalador, com a observação do campo)
--   em_manutencao  → em revisão no laboratório (obrigatório antes de liberar o que voltou do campo)
--   disponivel     → liberado pelo laboratório (exige chip vinculado), pronto para qualquer atividade
--   reservado      → separado para um chamado (painel de Liberação do Laboratório)
--   com_tecnico    → saiu para o técnico
--   instalado      → instalado no veículo (sai da disponibilidade)
--   descarte       → sem conserto
CREATE TABLE IF NOT EXISTS public.estoque_disponibilidade (
  serie text PRIMARY KEY CHECK (length(btrim(serie)) BETWEEN 3 AND 60),
  equipamento_codigo bigint,
  modelo text,
  chip text,
  situacao text NOT NULL DEFAULT 'disponivel'
    CHECK (situacao IN ('entregue_base', 'em_manutencao', 'disponivel', 'reservado', 'com_tecnico', 'instalado', 'descarte')),
  chamado_id uuid REFERENCES public.service_tickets(id) ON DELETE SET NULL,
  liberacao_item_id uuid REFERENCES public.ticket_liberacao_items(id) ON DELETE SET NULL,
  liberado_por uuid,
  liberado_por_nome text,
  liberado_em timestamptz,
  observacao text,
  origem text NOT NULL DEFAULT 'laboratorio' CHECK (origem IN ('laboratorio', 'seu_instalador')),
  si_transacao_id text UNIQUE,
  tecnico_nome text,
  cliente_nome text,
  situacao_desde timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estoque_disponibilidade_situacao_idx ON public.estoque_disponibilidade (situacao, modelo);
CREATE INDEX IF NOT EXISTS estoque_disponibilidade_chamado_idx ON public.estoque_disponibilidade (chamado_id);

CREATE TABLE IF NOT EXISTS public.estoque_disponibilidade_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serie text NOT NULL REFERENCES public.estoque_disponibilidade(serie) ON DELETE CASCADE,
  de text,
  para text NOT NULL,
  observacao text,
  chamado_id uuid,
  user_id uuid DEFAULT auth.uid(),
  user_nome text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estoque_disponibilidade_eventos_serie_idx ON public.estoque_disponibilidade_eventos (serie, created_at DESC);

ALTER TABLE public.estoque_disponibilidade ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estoque_disponibilidade_eventos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "estoque_disponibilidade_staff" ON public.estoque_disponibilidade;
CREATE POLICY "estoque_disponibilidade_staff" ON public.estoque_disponibilidade FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "estoque_disponibilidade_eventos_staff" ON public.estoque_disponibilidade_eventos;
CREATE POLICY "estoque_disponibilidade_eventos_staff" ON public.estoque_disponibilidade_eventos FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.estoque_disponibilidade, public.estoque_disponibilidade_eventos TO authenticated;
GRANT ALL ON public.estoque_disponibilidade, public.estoque_disponibilidade_eventos TO service_role;

-- Histórico automático de toda mudança de situação (depois de gravar, por causa da chave estrangeira).
CREATE OR REPLACE FUNCTION public.estoque_disponibilidade_desde()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN NEW.situacao_desde := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS estoque_disponibilidade_desde_trg ON public.estoque_disponibilidade;
CREATE TRIGGER estoque_disponibilidade_desde_trg BEFORE UPDATE ON public.estoque_disponibilidade
  FOR EACH ROW EXECUTE FUNCTION public.estoque_disponibilidade_desde();

CREATE OR REPLACE FUNCTION public.estoque_disponibilidade_evento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nome text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.situacao IS NOT DISTINCT FROM OLD.situacao AND NEW.chamado_id IS NOT DISTINCT FROM OLD.chamado_id THEN
    RETURN NULL;
  END IF;
  SELECT p.name INTO nome FROM public.profiles p WHERE p.user_id = auth.uid();
  INSERT INTO public.estoque_disponibilidade_eventos (serie, de, para, observacao, chamado_id, user_id, user_nome)
  VALUES (NEW.serie, CASE WHEN TG_OP = 'UPDATE' THEN OLD.situacao END, NEW.situacao, NEW.observacao, NEW.chamado_id, auth.uid(),
    coalesce(nome, CASE WHEN NEW.origem = 'seu_instalador' THEN 'Seu Instalador' END));
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS estoque_disponibilidade_evento_trg ON public.estoque_disponibilidade;
CREATE TRIGGER estoque_disponibilidade_evento_trg AFTER INSERT OR UPDATE ON public.estoque_disponibilidade
  FOR EACH ROW EXECUTE FUNCTION public.estoque_disponibilidade_evento();
