-- Encaixe do JC400 / JC400D e do JC400A no padrão de serviços (pedido do Felipe, 09/12): itens criados na
-- Liberação de Equipamento como "JC400D / AD" e "Jc400A". Idempotente: não repete item na empresa.
DO $$
DECLARE
  _jc400d uuid := (SELECT id FROM public.liberacao_equipamento_items WHERE name ILIKE 'jc400d%' ORDER BY created_at NULLS LAST LIMIT 1);
  _jc400a uuid := (SELECT id FROM public.liberacao_equipamento_items WHERE name ILIKE 'jc400a%' ORDER BY created_at NULLS LAST LIMIT 1);
BEGIN
  IF _jc400d IS NOT NULL THEN
    INSERT INTO public.company_service_templates (company_id, name, description, position, liberacao_item_id)
    SELECT t.company_id, i.name, m.obs, m.pos, i.id
    FROM (VALUES
      ('f455a071-7e51-472b-acec-445bb17aab28', 'Sensor de fadiga', 1),  -- Ambilev
      ('c0b55685-710e-4edf-9ecb-dfef64feec3b', 'Sensor de fadiga', 1),  -- Consorcio Mina Fabrica
      ('138aced4-f0af-42bb-a032-4a9157ec222a', 'Sensor de fadiga', 2),  -- Master Modulos
      ('25a14a9e-21c3-4ad0-8025-0007cf90dc1b', '', 3),                  -- L10
      ('2bba6ce7-c129-4311-885a-13edcb2f501c', 'Fadiga, opcional do cliente', 1) -- Projel
    ) AS m(tpl_id, obs, pos)
    JOIN public.company_service_templates t ON t.id = m.tpl_id::uuid
    JOIN public.liberacao_equipamento_items i ON i.id = _jc400d
    WHERE NOT EXISTS (SELECT 1 FROM public.company_service_templates x WHERE x.company_id = t.company_id AND x.liberacao_item_id = _jc400d);
    -- Texto antigo agora todo encaixado (L10 fica: o crachá não tem item).
    DELETE FROM public.company_service_templates WHERE liberacao_item_id IS NULL AND id IN (
      'f455a071-7e51-472b-acec-445bb17aab28'::uuid, 'c0b55685-710e-4edf-9ecb-dfef64feec3b'::uuid,
      '138aced4-f0af-42bb-a032-4a9157ec222a'::uuid, '2bba6ce7-c129-4311-885a-13edcb2f501c'::uuid);
  END IF;
  IF _jc400a IS NOT NULL THEN
    INSERT INTO public.company_service_templates (company_id, name, description, position, liberacao_item_id)
    SELECT t.company_id, i.name, 'Com câmera externa no alto da cabine filmando o tanque', 0, i.id
    FROM public.company_service_templates t JOIN public.liberacao_equipamento_items i ON i.id = _jc400a
    WHERE t.id = 'fdfedb39-64e7-4241-9196-881298983d89'::uuid  -- Expresso BH
      AND NOT EXISTS (SELECT 1 FROM public.company_service_templates x WHERE x.company_id = t.company_id AND x.liberacao_item_id = _jc400a);
    DELETE FROM public.company_service_templates WHERE liberacao_item_id IS NULL AND id = 'fdfedb39-64e7-4241-9196-881298983d89'::uuid;
  END IF;
END $$;
