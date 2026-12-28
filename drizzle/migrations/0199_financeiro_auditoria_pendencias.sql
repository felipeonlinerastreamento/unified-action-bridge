-- =====================================================================
-- 0199 — Financeiro › Auditoria de fornecedores › Pendências escritas à mão (28/12/2026).
-- Além das pendências calculadas (dado que falta), a pessoa registra uma tarefa por fornecedor. Concluir
-- exige observação. Autor e datas são gravados pelo banco; criar, concluir e excluir ficam em fin_evidencias.
-- Acesso: can_access_finance(), como o resto dos fin_*.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.fin_fornecedor_pendencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fornecedor_id uuid NOT NULL REFERENCES public.fin_fornecedores(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  detalhe text CHECK (detalhe IS NULL OR length(detalhe) <= 1000),
  quem text NOT NULL DEFAULT 'Financeiro' CHECK (quem IN ('Financeiro','Fornecedor')),
  criado_por uuid,
  criado_por_nome text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  observacao text CHECK (observacao IS NULL OR length(btrim(observacao)) BETWEEN 1 AND 1000), -- preenchida = concluída
  concluido_por uuid,
  concluido_por_nome text,
  concluido_em timestamptz
);
CREATE INDEX IF NOT EXISTS fin_fornecedor_pendencias_abertas_idx ON public.fin_fornecedor_pendencias (fornecedor_id) WHERE observacao IS NULL;

ALTER TABLE public.fin_evidencias DROP CONSTRAINT IF EXISTS fin_evidencias_tipo_check;
ALTER TABLE public.fin_evidencias ADD CONSTRAINT fin_evidencias_tipo_check
  CHECK (tipo IN ('regra_alterada','valor_divergente','aumento_valor','boleto_fora_dda','dda_sem_cobranca','aprovacao','pagamento','tributo_divergente','tarifa_alterada','medicao_conferida','conclusao','pendencia'));

CREATE OR REPLACE FUNCTION public.fin_pendencia_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nome text := (SELECT name FROM public.profiles WHERE user_id = auth.uid() LIMIT 1);
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.criado_por := auth.uid();
    IF auth.uid() IS NOT NULL THEN NEW.criado_por_nome := nome; END IF; -- sem login (rotina do sistema): mantém o nome informado
    NEW.criado_em := now();
    NEW.observacao := NULL; NEW.concluido_por := NULL; NEW.concluido_por_nome := NULL; NEW.concluido_em := NULL;
  ELSE
    NEW.criado_por := OLD.criado_por; NEW.criado_por_nome := OLD.criado_por_nome; NEW.criado_em := OLD.criado_em;
    IF NEW.observacao IS NULL THEN
      NEW.concluido_por := NULL; NEW.concluido_por_nome := NULL; NEW.concluido_em := NULL;
    ELSIF NEW.observacao IS DISTINCT FROM OLD.observacao THEN
      NEW.concluido_por := auth.uid(); NEW.concluido_por_nome := nome; NEW.concluido_em := now();
    ELSE
      NEW.concluido_por := OLD.concluido_por; NEW.concluido_por_nome := OLD.concluido_por_nome; NEW.concluido_em := OLD.concluido_em;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_pendencia_autor ON public.fin_fornecedor_pendencias;
CREATE TRIGGER fin_pendencia_autor BEFORE INSERT OR UPDATE ON public.fin_fornecedor_pendencias FOR EACH ROW EXECUTE FUNCTION public.fin_pendencia_autor();

CREATE OR REPLACE FUNCTION public.fin_pendencia_evidencia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.fin_fornecedor_pendencias := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.fin_fornecedores WHERE id = r.fornecedor_id) THEN RETURN NULL; END IF;
  INSERT INTO public.fin_evidencias (fornecedor_id, tipo, titulo, descricao, dados, user_id)
  VALUES (r.fornecedor_id, 'pendencia',
    CASE WHEN TG_OP = 'INSERT' THEN 'Pendência criada' WHEN TG_OP = 'DELETE' THEN 'Pendência excluída' WHEN NEW.observacao IS NOT NULL THEN 'Pendência concluída' ELSE 'Pendência alterada' END,
    concat_ws(': ', r.titulo, r.observacao), to_jsonb(r), auth.uid());
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fin_pendencia_evidencia ON public.fin_fornecedor_pendencias;
CREATE TRIGGER fin_pendencia_evidencia AFTER INSERT OR UPDATE OR DELETE ON public.fin_fornecedor_pendencias FOR EACH ROW EXECUTE FUNCTION public.fin_pendencia_evidencia();

ALTER TABLE public.fin_fornecedor_pendencias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_fornecedor_pendencias FROM anon;
GRANT ALL ON public.fin_fornecedor_pendencias TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fin_fornecedor_pendencias TO authenticated;
DROP POLICY IF EXISTS "Only active staff" ON public.fin_fornecedor_pendencias;
CREATE POLICY "Only active staff" ON public.fin_fornecedor_pendencias AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS fin_fornecedor_pendencias_all ON public.fin_fornecedor_pendencias;
CREATE POLICY fin_fornecedor_pendencias_all ON public.fin_fornecedor_pendencias FOR ALL TO authenticated
  USING (public.can_access_finance()) WITH CHECK (public.can_access_finance());
