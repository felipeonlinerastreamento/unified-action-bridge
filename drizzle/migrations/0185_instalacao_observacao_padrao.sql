-- Catálogo: observação marcada como "Padrão" no Gestão (é assim que se instala). No app do técnico
-- aparece em destaque e antes das outras. Só a marcação muda: o texto continua sem edição.
ALTER TABLE public.instalacao_observacoes
  ADD COLUMN IF NOT EXISTS padrao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS padrao_em timestamptz,
  ADD COLUMN IF NOT EXISTS padrao_por uuid;

-- Quem marca e quando vêm do login, não da tela.
CREATE OR REPLACE FUNCTION public.instalacao_observacao_padrao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.padrao IS DISTINCT FROM OLD.padrao THEN
    NEW.padrao_em := CASE WHEN NEW.padrao THEN now() END;
    NEW.padrao_por := CASE WHEN NEW.padrao THEN auth.uid() END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.instalacao_observacao_padrao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_instalacao_observacao_padrao ON public.instalacao_observacoes;
CREATE TRIGGER trg_instalacao_observacao_padrao BEFORE UPDATE ON public.instalacao_observacoes
  FOR EACH ROW EXECUTE FUNCTION public.instalacao_observacao_padrao();

DROP POLICY IF EXISTS instalacao_observacoes_padrao ON public.instalacao_observacoes;
CREATE POLICY instalacao_observacoes_padrao ON public.instalacao_observacoes FOR UPDATE TO authenticated
  USING (public.menu_liberado('instalacao')) WITH CHECK (public.menu_liberado('instalacao'));
GRANT UPDATE (padrao) ON public.instalacao_observacoes TO authenticated;
