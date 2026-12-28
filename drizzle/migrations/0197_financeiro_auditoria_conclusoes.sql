-- =====================================================================
-- 0197 — Financeiro › Auditoria de fornecedores › Conclusões (28/12/2026).
-- As conclusões são calculadas na hora; aqui fica só o que foi marcado como concluído: observação
-- (obrigatória), quem concluiu, quando e a foto dos números vistos. Autor e data são gravados pelo banco,
-- nunca pela tela. Concluir, alterar e reabrir ficam em fin_evidencias, que não pode ser apagada.
-- Acesso: can_access_finance(), como o resto dos fin_*.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.fin_fornecedor_conclusoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fornecedor_id uuid NOT NULL REFERENCES public.fin_fornecedores(id) ON DELETE CASCADE,
  chave text NOT NULL CHECK (length(chave) BETWEEN 1 AND 200),
  observacao text NOT NULL CHECK (length(btrim(observacao)) BETWEEN 1 AND 1000),
  dados jsonb NOT NULL DEFAULT '{}'::jsonb,
  concluido_por uuid,
  concluido_por_nome text,
  concluido_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fornecedor_id, chave)
);

ALTER TABLE public.fin_evidencias DROP CONSTRAINT IF EXISTS fin_evidencias_tipo_check;
ALTER TABLE public.fin_evidencias ADD CONSTRAINT fin_evidencias_tipo_check
  CHECK (tipo IN ('regra_alterada','valor_divergente','aumento_valor','boleto_fora_dda','dda_sem_cobranca','aprovacao','pagamento','tributo_divergente','tarifa_alterada','medicao_conferida','conclusao'));

CREATE OR REPLACE FUNCTION public.fin_conclusao_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.concluido_por := auth.uid();
  NEW.concluido_por_nome := (SELECT name FROM public.profiles WHERE user_id = auth.uid() LIMIT 1);
  NEW.concluido_em := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_conclusao_autor ON public.fin_fornecedor_conclusoes;
CREATE TRIGGER fin_conclusao_autor BEFORE INSERT OR UPDATE ON public.fin_fornecedor_conclusoes FOR EACH ROW EXECUTE FUNCTION public.fin_conclusao_autor();

CREATE OR REPLACE FUNCTION public.fin_conclusao_evidencia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.fin_fornecedor_conclusoes := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.fin_fornecedores WHERE id = r.fornecedor_id) THEN RETURN NULL; END IF;
  INSERT INTO public.fin_evidencias (fornecedor_id, tipo, titulo, descricao, dados, user_id)
  VALUES (r.fornecedor_id, 'conclusao',
    CASE TG_OP WHEN 'INSERT' THEN 'Conclusão marcada como concluída' WHEN 'UPDATE' THEN 'Observação da conclusão alterada' ELSE 'Conclusão reaberta' END,
    concat_ws(': ', r.dados->>'titulo', r.observacao), to_jsonb(r), auth.uid());
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fin_conclusao_evidencia ON public.fin_fornecedor_conclusoes;
CREATE TRIGGER fin_conclusao_evidencia AFTER INSERT OR UPDATE OR DELETE ON public.fin_fornecedor_conclusoes FOR EACH ROW EXECUTE FUNCTION public.fin_conclusao_evidencia();

ALTER TABLE public.fin_fornecedor_conclusoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_fornecedor_conclusoes FROM anon;
GRANT ALL ON public.fin_fornecedor_conclusoes TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fin_fornecedor_conclusoes TO authenticated;
DROP POLICY IF EXISTS "Only active staff" ON public.fin_fornecedor_conclusoes;
CREATE POLICY "Only active staff" ON public.fin_fornecedor_conclusoes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS fin_fornecedor_conclusoes_all ON public.fin_fornecedor_conclusoes;
CREATE POLICY fin_fornecedor_conclusoes_all ON public.fin_fornecedor_conclusoes FOR ALL TO authenticated
  USING (public.can_access_finance()) WITH CHECK (public.can_access_finance());
