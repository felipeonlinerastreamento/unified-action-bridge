-- Desempenho (continuação da 0099): as migrações 0045/0046 trocaram as políticas permissivas por
-- USING (public.is_active_staff()), que roda POR LINHA. Em service_tickets, ticket_comments e
-- zapi_messages isso deixa consultas com 5 a 8 segundos (ou estoura o tempo).
-- Aqui toda política que chama is_active_staff()/auth.uid() sem (SELECT ...) passa a usar
-- (SELECT ...), que o Postgres calcula uma vez por consulta. A regra de acesso não muda.
-- Com o sistema em uso, alterar muitas tabelas numa transação pode dar "deadlock": cada política
-- é tentada com espera curta; a que não conseguir trava é pulada (rodar de novo completa o resto).
SET LOCAL lock_timeout = '2s';
DO $$
DECLARE
  p record;
  novo_using text;
  novo_check text;
  alvo text;
  feitas int := 0;
  puladas int := 0;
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
      BEGIN
        IF novo_using IS DISTINCT FROM p.qual AND novo_using IS NOT NULL THEN
          EXECUTE format('ALTER POLICY %s USING (%s)', alvo, novo_using);
        END IF;
        IF novo_check IS DISTINCT FROM p.with_check AND novo_check IS NOT NULL THEN
          EXECUTE format('ALTER POLICY %s WITH CHECK (%s)', alvo, novo_check);
        END IF;
        feitas := feitas + 1;
      EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
        puladas := puladas + 1;
        RAISE WARNING 'Política pulada (tabela ocupada, rode de novo): %', alvo;
      END;
    END IF;
  END LOOP;
  RAISE WARNING 'RLS rápida: % política(s) ajustada(s), % pulada(s).', feitas, puladas;
END $$;

-- (ANALYZE fica fora: estatísticas já foram atualizadas no script 8.)
