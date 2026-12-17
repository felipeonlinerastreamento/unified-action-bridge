-- Conversa transferida só para um responsável (sem escolher setor): se a pessoa
-- não é do setor da conversa, a conversa passa para o setor principal dela
-- (o setor atribuído há mais tempo, como setor_principal_do_usuario).
-- Vale para qualquer caminho (Transferir, Atribuir a mim, lista de operadores,
-- rotinas), porque é um gatilho. Não mexe quando o setor também mudou no mesmo
-- UPDATE (escolha explícita), em grupos, nem quando a pessoa não tem setor (ex.: admin).

CREATE OR REPLACE FUNCTION public.conversa_setor_do_responsavel(_user uuid, _setor_atual text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  -- null = manter o setor atual
  WITH setores AS (
    SELECT s.name, a.created_at
      FROM public.user_sector_assignments a
      JOIN public.sectors s ON s.id = a.sector_id
     WHERE a.user_id = _user AND coalesce(s.is_active, true)
  )
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM setores) THEN NULL
    WHEN _setor_atual IS NOT NULL
         AND EXISTS (SELECT 1 FROM setores WHERE lower(trim(name)) = lower(trim(_setor_atual))) THEN NULL
    ELSE (SELECT name FROM setores ORDER BY created_at ASC LIMIT 1)
  END
$$;

REVOKE ALL ON FUNCTION public.conversa_setor_do_responsavel(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.conversa_eh_grupo(_phone text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(_phone, '') ~* '@g\.us|-group|-[0-9]{8,}'
      OR length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) > 15
$$;

CREATE OR REPLACE FUNCTION public.trg_conversa_segue_setor_do_responsavel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _novo text;
BEGIN
  IF NEW.assigned_to IS NULL
     OR NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to
     OR NEW.sector_name IS DISTINCT FROM OLD.sector_name
     OR public.conversa_eh_grupo(NEW.phone) THEN
    RETURN NEW;
  END IF;
  _novo := public.conversa_setor_do_responsavel(NEW.assigned_to, NEW.sector_name);
  IF _novo IS NOT NULL THEN
    NEW.sector_name := _novo;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_conversa_segue_setor_do_responsavel ON public.zapi_chats;
CREATE TRIGGER trg_conversa_segue_setor_do_responsavel
  BEFORE UPDATE OF assigned_to ON public.zapi_chats
  FOR EACH ROW EXECUTE FUNCTION public.trg_conversa_segue_setor_do_responsavel();

-- Conversas abertas de hoje: acerta o setor das que estão com um responsável de outro setor.
UPDATE public.zapi_chats c
   SET sector_name = x.novo
  FROM (
    SELECT id, public.conversa_setor_do_responsavel(assigned_to, sector_name) AS novo
      FROM public.zapi_chats
     WHERE assigned_to IS NOT NULL
       AND coalesce(status, '') <> 'finalizado'  -- conversas reabertas podem manter closed_at antigo
       AND NOT public.conversa_eh_grupo(phone)
  ) x
 WHERE x.id = c.id AND x.novo IS NOT NULL;
