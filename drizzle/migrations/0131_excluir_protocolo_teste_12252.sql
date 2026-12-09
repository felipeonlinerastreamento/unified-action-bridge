-- Exclusão pedida pelo Felipe em 09/12/2026: protocolo de teste #12252 (contato Felipe, placa SYX4E66)
-- e a solicitação de serviço técnico ligada a ele. Só apaga se id, protocolo e telefone baterem.
DO $$
DECLARE
  _id uuid := 'a83bdcf0-b5fe-42e9-9c6a-12af74df37a4';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.service_tickets
    WHERE id = _id AND protocol_number = 12252 AND contact_phone = '5531994730315'
  ) THEN
    RAISE NOTICE 'Protocolo 12252 não encontrado (ou já excluído); nada a fazer.';
    RETURN;
  END IF;
  -- A solicitação técnica tem FK com ON DELETE SET NULL: apagar antes, para não ficar órfã.
  DELETE FROM public.technical_service_terms WHERE ticket_id = _id;
  -- Demais vínculos: CASCADE (comentários, histórico) ou SET NULL (referências).
  DELETE FROM public.service_tickets WHERE id = _id;
END $$;
