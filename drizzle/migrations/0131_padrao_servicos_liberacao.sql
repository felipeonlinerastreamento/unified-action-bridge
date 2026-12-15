-- Padrão de serviços da empresa = itens de Configurações › Encaminhamento › Liberação de Equipamento + observação.
-- Encaixe dos textos antigos (pedido do Felipe, 09/12): cada empresa ganha uma linha por item; o texto antigo é
-- guardado em company_service_templates_texto_antigo e só fica na tela quando algo não teve item no catálogo.

ALTER TABLE public.company_service_templates
  ADD COLUMN IF NOT EXISTS liberacao_item_id uuid REFERENCES public.liberacao_equipamento_items(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF to_regclass('public.company_service_templates_texto_antigo') IS NOT NULL THEN RETURN; END IF;
  CREATE TABLE public.company_service_templates_texto_antigo AS SELECT *, now() AS copiado_em FROM public.company_service_templates;
  ALTER TABLE public.company_service_templates_texto_antigo ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.company_service_templates (company_id, name, description, position, liberacao_item_id)
  SELECT t.company_id, i.name, m.obs, m.pos, i.id
  FROM (VALUES
    ('07db4c4b-71d2-408d-9486-9b46194510f4', 'a38e4f6f-7ea0-4cb9-98d6-5731402aa781', 'Enviar lacre. OS com tipo "Instalação câmera com lacre"', 0),
    ('35cc367d-1ea6-4f6f-bfe0-cfa2320c8b56', 'a38e4f6f-7ea0-4cb9-98d6-5731402aa781', 'Enviar lacre. OS com tipo "Instalação câmera com lacre"', 0),
    ('7e8517a4-4fb1-4755-8e57-2f07042d2264', '7f72af29-fff5-4ee1-8195-b32990ea85b3', 'Com ST340UR', 0),
    ('2da86de4-193d-43f2-a014-e7c6b007c35a', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Base DDMX', 0),
    ('f455a071-7e51-472b-acec-445bb17aab28', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Radar Frota. Ligar o sensor de entrada de chuva no sensor de freio. Confirmar se vai TAG', 0),
    ('0222c08f-4a83-4016-be72-326b4a84d234', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Frota', 0),
    ('0222c08f-4a83-4016-be72-326b4a84d234', 'c5186a99-2ecb-4d58-b3e7-1352a3654a23', 'RFID 125', 1),
    ('0222c08f-4a83-4016-be72-326b4a84d234', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Sensor de fadiga', 2),
    ('05ad2dff-1396-47df-a5e9-3944e71208a8', '696cf2f2-ba3d-4971-aa54-b8b97ad445e9', 'Todos os veículos. Configurar a câmera para gravar 1 hora a mais com a ignição desligada', 0),
    ('05ad2dff-1396-47df-a5e9-3944e71208a8', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'Rastreador simples', 1),
    ('673ad15b-bac0-4f70-83f0-79f001425971', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Sensor de fadiga (YUV)', 0),
    ('673ad15b-bac0-4f70-83f0-79f001425971', 'c8774f4b-4d32-4e02-9351-8a4e4c502fab', 'Sensor de passageiro SSX', 1),
    ('673ad15b-bac0-4f70-83f0-79f001425971', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Radar Frota', 2),
    ('673ad15b-bac0-4f70-83f0-79f001425971', 'f077a930-e889-4905-b27b-ccc2846ecc2b', 'Ideal + chave de desbloqueio', 3),
    ('c0b55685-710e-4edf-9ecb-dfef64feec3b', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Radar Frota', 0),
    ('f1437c28-1315-4ef9-a48d-fefcca3f28a2', '6aa28364-3ff1-4153-ad87-04c54940759b', 'Plataforma SSX. Identificador dupla frequência', 0),
    ('f1437c28-1315-4ef9-a48d-fefcca3f28a2', '6e49fb77-eb08-4cab-81ae-766c1e14f56c', '', 1),
    ('b2ccfaff-c859-4596-97f6-346ee5be7317', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Câmera G40Pro YUV', 0),
    ('b2ccfaff-c859-4596-97f6-346ee5be7317', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Radar Frota', 1),
    ('b2ccfaff-c859-4596-97f6-346ee5be7317', '0f35f8fb-b420-4365-b2e0-447298c12e14', 'RFID 13.56', 2),
    ('25a14a9e-21c3-4ad0-8025-0007cf90dc1b', '7f72af29-fff5-4ee1-8195-b32990ea85b3', '', 0),
    ('25a14a9e-21c3-4ad0-8025-0007cf90dc1b', 'dc6933b8-4e39-4211-8a3e-69fcde567d01', '', 1),
    ('25a14a9e-21c3-4ad0-8025-0007cf90dc1b', '696cf2f2-ba3d-4971-aa54-b8b97ad445e9', '', 2),
    ('f8d8cb26-fd5e-480e-bb01-39c646651016', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', '', 0),
    ('f8d8cb26-fd5e-480e-bb01-39c646651016', 'c5186a99-2ecb-4d58-b3e7-1352a3654a23', 'RFID 125', 1),
    ('907f9817-8c46-437c-8ab3-8dc20cae5aad', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'J16', 0),
    ('1bc45fef-e791-4519-bae5-64d25c4ebbd7', '84253fb3-cbd5-47a8-96be-326da9bc7220', '', 0),
    ('e5e42610-d2e1-43b0-9c27-81188b2a84ee', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'Normalmente J16 + chip multioperadora. Plataforma SSX', 0),
    ('138aced4-f0af-42bb-a032-4a9157ec222a', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Radar Frota', 0),
    ('138aced4-f0af-42bb-a032-4a9157ec222a', '0f35f8fb-b420-4365-b2e0-447298c12e14', 'RFID 13.56', 1),
    ('3d64de21-8a24-4d58-a745-d2f5a59f5a7f', '25787077-bf14-4c7b-b622-b4b651041ae8', '+ Bloqueio + buzzer auxiliar mais potente', 0),
    ('3d64de21-8a24-4d58-a745-d2f5a59f5a7f', 'c5186a99-2ecb-4d58-b3e7-1352a3654a23', 'Motoristas embarcados no equipamento: só libera a partida com motorista cadastrado', 1),
    ('efc06457-de37-4d1e-9b43-2227feccd871', '1fe5bfaa-b0e9-44ed-b71f-8cb0656a8b42', 'Telemetria com leitor iButton', 0),
    ('9bd01ea6-c06d-466a-9cc4-02086085f838', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'Equipamento 4G + chip multioperadora', 0),
    ('2bba6ce7-c129-4311-885a-13edcb2f501c', '1fe5bfaa-b0e9-44ed-b71f-8cb0656a8b42', 'Telemetria com leitor iButton', 0),
    ('6bf6fdf4-0bcb-4283-bbe1-1d267fabc5d8', '6aa28364-3ff1-4153-ad87-04c54940759b', 'Telemetria JR12, identificador dupla frequência, na SSX', 0),
    ('6bf6fdf4-0bcb-4283-bbe1-1d267fabc5d8', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Na SSX', 1),
    ('3b0b5f1c-4e27-4e34-ba6b-8515ca4ccad9', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Sensor de fadiga', 0),
    ('3b0b5f1c-4e27-4e34-ba6b-8515ca4ccad9', 'f69fda2a-3b8f-4d88-8389-d8aceee2c303', 'Leitor de passageiro + adesivo', 1),
    ('d9f4bae3-0912-463a-aa5d-f088c6669276', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'Base SSX', 0),
    ('68610978-c40b-42ad-9334-a444baa6d178', 'c5277c56-8965-4538-bde1-961146972ff6', 'Identificação de motorista dupla frequência ou 125 GHz. Normalmente Entrack + buzzer leitora', 0),
    ('49d42a75-96e8-4bac-97ff-7a5f9f2739f1', 'dc6933b8-4e39-4211-8a3e-69fcde567d01', '', 0),
    ('49d42a75-96e8-4bac-97ff-7a5f9f2739f1', '0e9c559c-651d-49a9-89bd-e72e70530db6', 'ST340UR. Plataforma SSX', 1),
    ('fa12c1cb-5269-4085-a145-2a31468a4440', '6aa28364-3ff1-4153-ad87-04c54940759b', 'Telemetria SSX + buzzer de excesso de velocidade + identificador dupla frequência. Chip padrão Vivo. Validar horímetro (máquinas) / hodômetro (veículos) no teste após a instalação', 0),
    ('fa12c1cb-5269-4085-a145-2a31468a4440', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Sensor de fadiga YUV. Cadastro na YUV: nome TAG + PLACA, ex.: "CB-1195 / TZI-5F24"', 1),
    ('fa12c1cb-5269-4085-a145-2a31468a4440', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'Alguns veículos', 2),
    ('27889484-1efe-4e89-81fc-d732529f264f', 'c5186a99-2ecb-4d58-b3e7-1352a3654a23', 'Crachá 125 GHz + bloqueio de ignição', 0),
    ('0d752777-1322-44cd-b54c-c1cd08a09220', '63040362-65ad-4631-ae53-ed95c017763e', '', 0),
    ('0d752777-1322-44cd-b54c-c1cd08a09220', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Fadiga', 1),
    ('5d421ff1-a4e3-491c-9b46-565299546108', '45af1d80-2f0f-4387-8f81-8c2e92428873', '', 0),
    ('5d421ff1-a4e3-491c-9b46-565299546108', '6e49fb77-eb08-4cab-81ae-766c1e14f56c', '', 1),
    ('67a9bd6f-d9f1-41e7-b461-87e15711a135', '63040362-65ad-4631-ae53-ed95c017763e', '+ sensor de freio: fio amarelo no negativo, fio laranja no sensor de freio', 0),
    ('67a9bd6f-d9f1-41e7-b461-87e15711a135', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Fadiga', 1),
    ('de3954a8-4cd5-4ece-9e8c-ce29e89475b6', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Câmera G40Pro YUV', 0),
    ('de3954a8-4cd5-4ece-9e8c-ce29e89475b6', 'c30130d0-c1f6-4275-8ccf-2f511ce17064', 'Telemetria Radar Frota', 1),
    ('de3954a8-4cd5-4ece-9e8c-ce29e89475b6', '0f35f8fb-b420-4365-b2e0-447298c12e14', 'RFID 13.56', 2),
    ('d2fdcc2e-fa6b-4a22-8467-39ea69ba8834', '25787077-bf14-4c7b-b622-b4b651041ae8', '+ Bloqueio. Cerca e velocidade máxima 110 km/h. Plataforma SSX (Systemsat), bloqueio automático por período. Rastreador oculto atrás do painel de instrumentos (obrigatório)', 0),
    ('dd904639-86c3-4060-8fc1-7d79c2411402', '84253fb3-cbd5-47a8-96be-326da9bc7220', 'Base SSX', 0),
    ('dd904639-86c3-4060-8fc1-7d79c2411402', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Câmera G40Pro', 1),
    ('b764b27a-e369-4f75-88c8-ea7e0f385097', '78ff57d4-4d7c-4f68-a64c-496cb76f3faa', 'J16', 0),
    ('42e5cf06-3258-4bda-8a19-2ef3738385ee', 'd0ecfe31-fb58-45a4-8fd4-c97e6f2c7314', 'Câmera G40Pro YUV', 0),
    ('42e5cf06-3258-4bda-8a19-2ef3738385ee', 'c8774f4b-4d32-4e02-9351-8a4e4c502fab', 'Identificação de passageiro: equipamento RS232 SSX + adesivo', 1),
    ('49d2b3c9-641f-4bf3-b1e3-c95ebde2ba70', 'c5186a99-2ecb-4d58-b3e7-1352a3654a23', 'RFID 125 com bloqueio', 0)
  ) AS m(tpl_id, item_id, obs, pos)
  JOIN public.company_service_templates t ON t.id = m.tpl_id::uuid
  JOIN public.liberacao_equipamento_items i ON i.id = m.item_id::uuid;

  -- Texto antigo totalmente encaixado: sai da tela (fica na cópia).
  DELETE FROM public.company_service_templates WHERE liberacao_item_id IS NULL AND id IN ('07db4c4b-71d2-408d-9486-9b46194510f4'::uuid, '35cc367d-1ea6-4f6f-bfe0-cfa2320c8b56'::uuid, '2da86de4-193d-43f2-a014-e7c6b007c35a'::uuid, '0222c08f-4a83-4016-be72-326b4a84d234'::uuid, '05ad2dff-1396-47df-a5e9-3944e71208a8'::uuid, '673ad15b-bac0-4f70-83f0-79f001425971'::uuid, 'f1437c28-1315-4ef9-a48d-fefcca3f28a2'::uuid, 'b2ccfaff-c859-4596-97f6-346ee5be7317'::uuid, '907f9817-8c46-437c-8ab3-8dc20cae5aad'::uuid, '1bc45fef-e791-4519-bae5-64d25c4ebbd7'::uuid, 'e5e42610-d2e1-43b0-9c27-81188b2a84ee'::uuid, '3d64de21-8a24-4d58-a745-d2f5a59f5a7f'::uuid, '9bd01ea6-c06d-466a-9cc4-02086085f838'::uuid, '6bf6fdf4-0bcb-4283-bbe1-1d267fabc5d8'::uuid, '3b0b5f1c-4e27-4e34-ba6b-8515ca4ccad9'::uuid, 'd9f4bae3-0912-463a-aa5d-f088c6669276'::uuid, '49d42a75-96e8-4bac-97ff-7a5f9f2739f1'::uuid, 'fa12c1cb-5269-4085-a145-2a31468a4440'::uuid, '27889484-1efe-4e89-81fc-d732529f264f'::uuid, '0d752777-1322-44cd-b54c-c1cd08a09220'::uuid, '5d421ff1-a4e3-491c-9b46-565299546108'::uuid, '67a9bd6f-d9f1-41e7-b461-87e15711a135'::uuid, 'de3954a8-4cd5-4ece-9e8c-ce29e89475b6'::uuid, 'd2fdcc2e-fa6b-4a22-8467-39ea69ba8834'::uuid, 'dd904639-86c3-4060-8fc1-7d79c2411402'::uuid, 'b764b27a-e369-4f75-88c8-ea7e0f385097'::uuid, '42e5cf06-3258-4bda-8a19-2ef3738385ee'::uuid, '49d2b3c9-641f-4bf3-b1e3-c95ebde2ba70'::uuid);
  -- O que sobrou de texto antigo vai para o fim da lista.
  UPDATE public.company_service_templates SET position = 100 WHERE liberacao_item_id IS NULL;
END $$;
