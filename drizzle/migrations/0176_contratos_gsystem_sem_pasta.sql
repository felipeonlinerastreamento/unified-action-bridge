-- 0176 — Contratos: os documentos trazidos do GSystem ficam na mesma lista, sem a pasta "GSystem" (Felipe, 22/12/2026).
-- A origem continua no selo "GSystem" e no filtro Origem. Só tira a pasta que a importação colocou.
-- contratos_protege barra mudanças em contrato já enviado fora do service role; aqui é só a pasta.
ALTER TABLE public.contratos DISABLE TRIGGER contratos_protege;
UPDATE public.contratos SET pasta = NULL WHERE provedor = 'gsystem' AND pasta = 'GSystem';
ALTER TABLE public.contratos ENABLE TRIGGER contratos_protege;
