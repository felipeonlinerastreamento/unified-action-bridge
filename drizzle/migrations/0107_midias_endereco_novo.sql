-- Fotos, áudios e anexos antigos ainda apontavam para o projeto antigo do Lovable
-- (xcdrekokfvzxnfefajlw.supabase.co), que não responde mais. Os arquivos já foram
-- copiados para este projeto; aqui só troca o endereço gravado.
-- Procura em colunas de texto do esquema public com nome de URL/arquivo/mídia.
DO $$
DECLARE
  c record;
  n bigint;
  total bigint := 0;
  antigo constant text := 'xcdrekokfvzxnfefajlw.supabase.co';
  novo   constant text := 'vxnjegqyrjpowgakzrsv.supabase.co';
BEGIN
  SET LOCAL lock_timeout = '5s';
  FOR c IN
    SELECT table_name, column_name, data_type
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND data_type IN ('text', 'character varying', 'jsonb')
       AND column_name ~* '(url|path|foto|photo|avatar|anexo|attach|arquivo|file|image|imagem|media|midia|comprovante|logo|link)'
       AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')
  LOOP
    BEGIN
      IF c.data_type = 'jsonb' THEN
        EXECUTE format('UPDATE public.%I SET %I = replace(%I::text, %L, %L)::jsonb WHERE %I::text LIKE %L',
          c.table_name, c.column_name, c.column_name, antigo, novo, c.column_name, '%' || antigo || '%');
      ELSE
        EXECUTE format('UPDATE public.%I SET %I = replace(%I, %L, %L) WHERE %I LIKE %L',
          c.table_name, c.column_name, c.column_name, antigo, novo, c.column_name, '%' || antigo || '%');
      END IF;
      GET DIAGNOSTICS n = ROW_COUNT;
      IF n > 0 THEN
        RAISE NOTICE '%.%: % linha(s)', c.table_name, c.column_name, n;
        total := total + n;
      END IF;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      RAISE WARNING '%.% pulada (tabela ocupada) — rode de novo depois', c.table_name, c.column_name;
    END;
  END LOOP;
  RAISE WARNING 'Endereços de mídia trocados: % linha(s)', total;
END $$;
