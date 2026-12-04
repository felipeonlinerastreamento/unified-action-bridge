-- Desempenho (continuação da 0099): as migrações 0045/0046 trocaram as políticas permissivas por
-- USING (public.is_active_staff()), que roda POR LINHA. Em service_tickets, ticket_comments e
-- zapi_messages isso deixa consultas com 5 a 8 segundos (ou estoura o tempo).
-- Aqui toda política que chama is_active_staff()/auth.uid() sem (SELECT ...) passa a usar
-- (SELECT ...), que o Postgres calcula uma vez por consulta. A regra de acesso não muda.
DO $$
DECLARE
  p record;
  novo_using text;
  novo_check text;
  alvo text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check
      FROM pg_policies
     WHERE schemaname IN ('public', 'storage')
       AND (coalesce(qual, '') ~ '(is_active_staff\(\)|auth\.uid\(\))'
            OR coalesce(with_check, '') ~ '(is_active_staff\(\)|auth\.uid\(\))')
  LOOP
    novo_using := p.qual;
    novo_check := p.with_check;
    IF novo_using IS NOT NULL AND novo_using !~ 'SELECT (public\.)?is_active_staff\(\)|SELECT auth\.uid\(\)' THEN
      novo_using := regexp_replace(novo_using, '(public\.)?is_active_staff\(\)', '(SELECT public.is_active_staff())', 'g');
      novo_using := regexp_replace(novo_using, 'auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    END IF;
    IF novo_check IS NOT NULL AND novo_check !~ 'SELECT (public\.)?is_active_staff\(\)|SELECT auth\.uid\(\)' THEN
      novo_check := regexp_replace(novo_check, '(public\.)?is_active_staff\(\)', '(SELECT public.is_active_staff())', 'g');
      novo_check := regexp_replace(novo_check, 'auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    END IF;
    IF novo_using IS DISTINCT FROM p.qual OR novo_check IS DISTINCT FROM p.with_check THEN
      alvo := format('%I ON %I.%I', p.policyname, p.schemaname, p.tablename);
      IF novo_using IS DISTINCT FROM p.qual AND novo_using IS NOT NULL THEN
        EXECUTE format('ALTER POLICY %s USING (%s)', alvo, novo_using);
      END IF;
      IF novo_check IS DISTINCT FROM p.with_check AND novo_check IS NOT NULL THEN
        EXECUTE format('ALTER POLICY %s WITH CHECK (%s)', alvo, novo_check);
      END IF;
    END IF;
  END LOOP;
END $$;

ANALYZE public.service_tickets;
ANALYZE public.ticket_comments;
ANALYZE public.zapi_messages;
ANALYZE public.zapi_chats;
